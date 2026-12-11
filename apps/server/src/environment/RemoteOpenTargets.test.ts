import { it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { describe, expect } from "vite-plus/test";

import * as ProcessRunner from "../processRunner.ts";
import * as RemoteOpenTargets from "./RemoteOpenTargets.ts";

const LAN_ADDRESS = "192.168.10.20";
const LINK_LOCAL_ADDRESS = "fe80::1";
// Zscaler Client Connector's tunnel address on macOS.
const VPN_TUNNEL_ADDRESS = "fc00::6440:1";

const encoder = new TextEncoder();

const layerSpawner = Layer.succeed(
  ChildProcessSpawner.ChildProcessSpawner,
  ChildProcessSpawner.make((command) => {
    const args = ChildProcess.isStandardCommand(command) ? command.args : [];
    const bonjour = args[0] === "--get" && args[1] === "LocalHostName";
    const exitCode = ChildProcessSpawner.ExitCode(bonjour ? 0 : 1);
    return Effect.succeed(
      ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode: Effect.succeed(exitCode),
        exitStatus: Effect.succeed({ _tag: "Exited", code: exitCode }),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        unref: Effect.succeed(Effect.void),
        stdin: Sink.drain,
        stdout: Stream.make(encoder.encode(bonjour ? "studio\n" : "")),
        stderr: Stream.empty,
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
      }),
    );
  }),
);
const layerNet = (input: {
  readonly ipv4: boolean;
  readonly ipv6: boolean;
  readonly lan: boolean;
}) =>
  Layer.succeed(NetService.NetService, {
    canListenOnHost: () => Effect.succeed(true),
    probeListenOnHost: () => Effect.succeed(true),
    isPortAvailableOnLoopback: () => Effect.succeed(true),
    hasListenerOnHost: (_port, host) =>
      host === LINK_LOCAL_ADDRESS
        ? Effect.die(new Error("Dialed a link-local address without its zone"))
        : host === VPN_TUNNEL_ADDRESS
          ? Effect.die(new Error("Dialed SSH on a VPN tunnel address"))
          : Effect.succeed(
              (host === "127.0.0.1" && input.ipv4) ||
                (host === "::1" && input.ipv6) ||
                (host === LAN_ADDRESS && input.lan),
            ),
    reserveLoopbackPort: () => Effect.succeed(40_000),
    findAvailablePort: (preferred) => Effect.succeed(preferred),
  });

const resolveTargets = (input: {
  readonly sshd: Parameters<typeof layerNet>[0];
  readonly hostname: string;
  readonly username: string | null;
  readonly tunnelAddresses?: ReadonlyArray<string>;
  readonly platform?: NodeJS.Platform;
}) =>
  Effect.flatMap(RemoteOpenTargets.RemoteOpenTargets, (service) => service.resolveTargets()).pipe(
    Effect.provideService(HostProcess.Platform, input.platform ?? "linux"),
    Effect.provideService(HostProcess.Hostname, input.hostname),
    Effect.provideService(HostProcess.Username, input.username),
    Effect.provideService(
      HostProcess.Addresses,
      Effect.succeed(
        new Set([
          "127.0.0.1",
          "::1",
          LAN_ADDRESS,
          LINK_LOCAL_ADDRESS,
          ...(input.tunnelAddresses ?? []),
        ]),
      ),
    ),
    Effect.provideService(
      HostProcess.TunnelAddresses,
      Effect.succeed(new Set(input.tunnelAddresses ?? [])),
    ),
    Effect.provide(
      RemoteOpenTargets.layer.pipe(
        Layer.provide(Layer.mergeAll(layerNet(input.sshd), ProcessRunner.layer)),
        Layer.provide(layerSpawner),
      ),
    ),
  );

describe("RemoteOpenTargets", () => {
  it.effect.each([
    { binding: "LAN address only", ipv4: false, lan: true },
    { binding: "loopback only", ipv4: true, lan: false },
  ])(
    "advertises the Mac's Bonjour name only if sshd accepts LAN connections ($binding)",
    ({ ipv4, lan }) =>
      Effect.gen(function* () {
        const targets = yield* resolveTargets({
          sshd: { ipv4, ipv6: false, lan },
          platform: "darwin",
          hostname: "buildbox",
          username: "t3-user",
        });
        expect(targets).toEqual(
          lan ? [{ kind: "mdns", host: "studio.local", username: "t3-user" }] : [],
        );
      }),
  );

  it.effect("advertises nothing when no sshd accepts", () =>
    Effect.gen(function* () {
      const targets = yield* resolveTargets({
        sshd: { ipv4: false, ipv6: false, lan: false },
        hostname: "bb-1",
        username: "t3-user",
      });
      expect(targets).toEqual([]);
    }),
  );

  it.effect("advertises the mDNS name of an FQDN hostname", () =>
    Effect.gen(function* () {
      const targets = yield* resolveTargets({
        sshd: { ipv4: false, ipv6: false, lan: true },
        hostname: "bb-1.example.com",
        username: "t3-user",
      });
      expect(targets).toEqual([{ kind: "mdns", host: "bb-1.local", username: "t3-user" }]);
    }),
  );

  it.effect("does not dial SSH on a VPN tunnel address", () =>
    Effect.gen(function* () {
      const targets = yield* resolveTargets({
        sshd: { ipv4: false, ipv6: false, lan: true },
        hostname: "bb-1",
        username: "t3-user",
        tunnelAddresses: [VPN_TUNNEL_ADDRESS],
      });
      expect(targets).toEqual([{ kind: "mdns", host: "bb-1.local", username: "t3-user" }]);
    }),
  );
});
