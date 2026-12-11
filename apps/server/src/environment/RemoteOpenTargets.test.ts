import { it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { describe, expect } from "vite-plus/test";

import * as RemoteOpenTargets from "./RemoteOpenTargets.ts";

const LAN_ADDRESS = "192.168.10.20";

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
      Effect.succeed(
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
}) =>
  Effect.flatMap(RemoteOpenTargets.RemoteOpenTargets, (service) => service.resolveTargets()).pipe(
    Effect.provideService(HostProcess.Platform, "linux"),
    Effect.provideService(HostProcess.Hostname, input.hostname),
    Effect.provideService(HostProcess.Username, input.username),
    Effect.provideService(
      HostProcess.Addresses,
      Effect.succeed(new Set(["127.0.0.1", "::1", LAN_ADDRESS])),
    ),
    Effect.provide(RemoteOpenTargets.layer.pipe(Layer.provide(layerNet(input.sshd)))),
  );

describe("RemoteOpenTargets", () => {
  it.effect.each([
    { binding: "LAN address only", ipv4: false, lan: true },
    { binding: "loopback only", ipv4: true, lan: false },
  ])("matches LAN editor availability to sshd on the $binding", ({ ipv4, lan }) =>
    Effect.gen(function* () {
      const targets = yield* resolveTargets({
        sshd: { ipv4, ipv6: false, lan },
        hostname: "bb-1",
        username: "t3-user",
      });
      expect(targets.length > 0).toBe(lan);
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
});
