import { type RemoteOpenTarget } from "@t3tools/contracts";
import { isLocalLoopbackHost } from "@t3tools/shared/hostClassification";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ProcessRunner from "../processRunner.ts";
import { makeStaleWhileRevalidate } from "./staleWhileRevalidate.ts";

const SSH_PORT = 22;
// Host addresses carry no zone, so dialing one leaves through an arbitrary interface.
const IPV6_LINK_LOCAL = /^fe[89ab][0-9a-f]:/i;
const TARGETS_CACHE_TTL = "60 seconds";

export class RemoteOpenTargets extends Context.Service<
  RemoteOpenTargets,
  {
    readonly resolveTargets: () => Effect.Effect<ReadonlyArray<RemoteOpenTarget>>;
    /** Waits for an expired value's refresh instead of answering stale. */
    readonly resolveSettledTargets: () => Effect.Effect<ReadonlyArray<RemoteOpenTarget>>;
  }
>()("t3/environment/RemoteOpenTargets") {}

/** @public */
export const make = Effect.gen(function* () {
  const net = yield* NetService.NetService;
  const processRunner = yield* ProcessRunner.ProcessRunner;

  // macOS publishes its Bonjour name (System Settings → Local Hostname), which can
  // differ from the Unix hostname; elsewhere mDNS uses the hostname's first label.
  const readMdnsHostLabel = Effect.gen(function* () {
    if ((yield* HostProcess.Platform) === "darwin") {
      const localHostName = yield* processRunner
        .run({
          command: "scutil",
          args: ["--get", "LocalHostName"],
          timeout: "5 seconds",
          timeoutBehavior: "timedOutResult",
        })
        .pipe(
          Effect.map((result) => (result.code === 0 ? result.stdout.trim() : "")),
          Effect.orElseSucceed(() => ""),
        );
      if (localHostName.length > 0) return localHostName;
    }
    const hostname = yield* HostProcess.Hostname;
    return hostname.split(".")[0]?.trim() ?? "";
  });

  const sshdListensOnAny = (addresses: Iterable<string>) =>
    Effect.forEach(addresses, (address) => net.hasListenerOnHost(SSH_PORT, address), {
      concurrency: "unbounded",
    }).pipe(Effect.map((listening) => listening.includes(true)));

  const discoverTargets = Effect.gen(function* () {
    const username = yield* HostProcess.Username;

    const hostAddresses = [...(yield* yield* HostProcess.Addresses)];

    const targets: Array<RemoteOpenTarget> = [];

    // Probe the addresses each peer dials: sshd may be bound (ListenAddress) to loopback or one interface alone.
    // Dialing a VPN tunnel address can loop inside the VPN client (Zscaler on macOS).
    const tunnelAddresses = yield* yield* HostProcess.TunnelAddresses;
    const lanAddresses = hostAddresses.filter(
      (address) =>
        !isLocalLoopbackHost(address) &&
        !IPV6_LINK_LOCAL.test(address) &&
        !tunnelAddresses.has(address),
    );
    if (!(yield* sshdListensOnAny(lanAddresses))) return targets;

    const mdnsHostLabel = yield* readMdnsHostLabel;
    if (mdnsHostLabel.length > 0) {
      targets.push({
        kind: "mdns",
        host: `${mdnsHostLabel}.local`,
        ...(username === null ? {} : { username }),
      });
    }

    return targets;
  });

  // Advertised on every client connect; probing sshd is slow
  // on a loaded host, so serve the last result while it refreshes.
  const cachedTargets = yield* makeStaleWhileRevalidate(discoverTargets, TARGETS_CACHE_TTL);

  return RemoteOpenTargets.of({
    resolveTargets: Effect.fn("RemoteOpenTargets.resolveTargets")(function () {
      return cachedTargets.read;
    }),
    resolveSettledTargets: Effect.fn("RemoteOpenTargets.resolveSettledTargets")(function () {
      return cachedTargets.settled;
    }),
  });
});

export const layer = Layer.effect(RemoteOpenTargets, make);
