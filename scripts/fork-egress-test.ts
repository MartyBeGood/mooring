#!/usr/bin/env node
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Command } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { judgeEgress } from "./fork-egress-judge.ts";
import { EgressEvent } from "./fork-egress-sink.ts";

const NETNS = "mooring-egress";
const PORTS = { tcpPort: 15080, dnsPort: 15053, udpPort: 15090 };
const NSS_NICKNAME = "mooring-egress";
export const CANARY_HOST = "egress-canary.invalid";
const CANARY_SCRIPT = `const get = (url) => fetch(url, { signal: AbortSignal.timeout(10000) }).then((response) => response.arrayBuffer()).catch(() => {});
get("http://${CANARY_HOST}/").then(() => get("https://${CANARY_HOST}/"));`;

export class EgressSetupError extends Schema.TaggedError<EgressSetupError>()("EgressSetupError", {
  detail: Schema.String,
}) {
  override get message(): string {
    return this.detail;
  }
}

export class EgressViolationsError extends Schema.TaggedError<EgressViolationsError>()(
  "EgressViolationsError",
  { count: Schema.Number },
) {
  override get message(): string {
    return `The egress test logged ${this.count} violation(s); see them above.`;
  }
}

export function netnsSetupCommands(input: {
  readonly name: string;
  readonly tcpPort: number;
  readonly dnsPort: number;
  readonly udpPort: number;
  readonly hostsFile: string;
}): ReadonlyArray<ReadonlyArray<string>> {
  const exec = (...argv: Array<string>) => ["ip", "netns", "exec", input.name, ...argv];
  const redirects = (tool: string, linkLocal: string) =>
    [
      ["-p", "udp", "--dport", "53", "-j", "REDIRECT", "--to-ports", String(input.dnsPort)],
      // The server's cloud metadata probe must time out on the dummy route, not reach the sink.
      ["-d", linkLocal, "-j", "RETURN"],
      [
        "-p",
        "tcp",
        "-m",
        "addrtype",
        "!",
        "--dst-type",
        "LOCAL",
        "-j",
        "REDIRECT",
        "--to-ports",
        String(input.tcpPort),
      ],
      [
        "-p",
        "udp",
        "-m",
        "addrtype",
        "!",
        "--dst-type",
        "LOCAL",
        "-j",
        "REDIRECT",
        "--to-ports",
        String(input.udpPort),
      ],
    ].map((rule) => exec(tool, "-t", "nat", "-A", "OUTPUT", ...rule));
  const etc = `/etc/netns/${input.name}`;
  return [
    ["ip", "netns", "add", input.name],
    exec("ip", "link", "set", "lo", "up"),
    exec("ip", "link", "add", "dummy0", "type", "dummy"),
    exec("ip", "link", "set", "dummy0", "up"),
    exec("ip", "addr", "add", "10.203.0.1/32", "dev", "dummy0"),
    exec("ip", "-6", "addr", "add", "fd00:203::1/128", "dev", "dummy0", "nodad"),
    exec("ip", "route", "add", "default", "dev", "dummy0"),
    exec("ip", "-6", "route", "add", "default", "dev", "dummy0"),
    ...redirects("iptables", "169.254.0.0/16"),
    ...redirects("ip6tables", "fe80::/10"),
    // `ip netns exec` bind-mounts these over /etc, so getaddrinfo cannot reach systemd-resolved or avahi over a Unix socket.
    ["mkdir", "-p", etc],
    ["sh", "-c", `printf 'nameserver 192.0.2.53\\n' > ${etc}/resolv.conf`],
    ["sh", "-c", `printf 'hosts: files dns\\n' > ${etc}/nsswitch.conf`],
    ["install", "-m", "644", input.hostsFile, `${etc}/hosts`],
  ];
}

// Without `myhostname` in nsswitch, a hostname missing from /etc/hosts would become a DNS query to the sink.
// The host's names must resolve to loopback: the server probes its own addresses (sshd on port 22), and a runner's pinned LAN address is not local in the namespace, so the probe would reach the sink.
export function netnsHosts(hosts: string, hostname: string): string {
  const names = [...new Set([hostname, hostname.split(".")[0] ?? ""])].filter(
    (name) => name !== "",
  );
  const isName = (alias: string) =>
    names.some((name) => name.toLowerCase() === alias.toLowerCase());
  const present = new Set<string>();
  const lines = hosts.split("\n").flatMap((line) => {
    const [address = "", ...aliases] = (line.split("#")[0] ?? "").trim().split(/\s+/);
    if (address.startsWith("127.") || address === "::1") {
      for (const alias of aliases) present.add(alias.toLowerCase());
      return [line];
    }
    if (!aliases.some(isName)) return [line];
    const others = aliases.filter((alias) => !isName(alias));
    return others.length === 0 ? [] : [[address, ...others].join(" ")];
  });
  const missing = names.filter((name) => !present.has(name.toLowerCase()));
  const rewritten = lines.join("\n");
  if (missing.length === 0) return rewritten;
  const base = rewritten === "" || rewritten.endsWith("\n") ? rewritten : `${rewritten}\n`;
  return `${base}127.0.1.1 ${missing.join(" ")}\n::1 ${missing.join(" ")}\n`;
}

const isCanaryEvent = (event: EgressEvent) =>
  (event.kind === "dns" && event.name === CANARY_HOST) ||
  (event.kind === "tls" && event.sni === CANARY_HOST) ||
  (event.kind === "http" && event.host === CANARY_HOST);

export function splitCanary(events: ReadonlyArray<EgressEvent>): {
  readonly canarySeen: boolean;
  readonly rest: ReadonlyArray<EgressEvent>;
} {
  const canary = events.filter(isCanaryEvent);
  return {
    canarySeen:
      canary.some((event) => event.kind === "dns") &&
      canary.some((event) => event.kind === "tls" && event.handshake === "ok") &&
      canary.some((event) => event.kind === "http" && !event.tls) &&
      canary.some((event) => event.kind === "http" && event.tls),
    rest: events.filter((event) => !isCanaryEvent(event)),
  };
}

export function netnsTeardownCommands(name: string): ReadonlyArray<ReadonlyArray<string>> {
  return [
    ["ip", "netns", "delete", name],
    ["rm", "-rf", `/etc/netns/${name}`],
  ];
}

export function userCommandInNetns(
  name: string,
  user: string,
  env: Readonly<Record<string, string>>,
  argv: ReadonlyArray<string>,
): ReadonlyArray<string> {
  return [
    "ip",
    "netns",
    "exec",
    name,
    "sudo",
    "-u",
    user,
    "--",
    "env",
    "-i",
    ...Object.entries(env).map(([key, value]) => `${key}=${value}`),
    ...argv,
  ];
}

const exitCodeOf = Effect.fn("forkEgressTest.exitCodeOf")(function* (
  program: string,
  args: ReadonlyArray<string>,
  options: { readonly cwd?: string } = {},
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(
    ChildProcess.make(program, [...args], {
      ...options,
      stdin: "ignore",
      stdout: "inherit",
      stderr: "inherit",
    }),
  );
  return Number(yield* child.exitCode);
}, Effect.scoped);

const runOrFail = Effect.fn("forkEgressTest.runOrFail")(function* (
  program: string,
  args: ReadonlyArray<string>,
) {
  const code = yield* exitCodeOf(program, args);
  if (code !== 0) {
    return yield* new EgressSetupError({
      detail: `${program} ${args.join(" ")} exited with ${code}.`,
    });
  }
});

const sudoAll = (commands: ReadonlyArray<ReadonlyArray<string>>) =>
  Effect.forEach(commands, (argv) => runOrFail("sudo", ["-n", ...argv]), { discard: true });

const sudoAllIgnoringFailures = (commands: ReadonlyArray<ReadonlyArray<string>>) =>
  Effect.forEach(commands, (argv) => Effect.ignore(exitCodeOf("sudo", ["-n", ...argv])), {
    discard: true,
  });

const decodeEvent = Schema.decodeUnknownOption(Schema.fromJsonString(EgressEvent));

export const runEgressTest = Effect.fn("runEgressTest")(
  function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const platform = yield* HostProcess.Platform;
    if (platform !== "linux" || (yield* exitCodeOf("sudo", ["-n", "true"])) !== 0) {
      return yield* new EgressSetupError({
        detail:
          "The egress test needs Linux and passwordless sudo; it runs in the fork-verify workflow.",
      });
    }
    const repoRoot = path.resolve(yield* path.fromFileUrl(new URL(".", import.meta.url)), "..");
    for (const built of ["apps/desktop/dist-electron", "apps/web/dist"]) {
      if (!(yield* fs.exists(path.join(repoRoot, built)))) {
        return yield* new EgressSetupError({ detail: "Run `vp run build:desktop` first." });
      }
    }
    const node = yield* HostProcess.ExecutablePath;
    const electronPath = yield* spawner
      .string(
        ChildProcess.make(node, ["-p", "require('./apps/desktop/node_modules/electron')"], {
          cwd: repoRoot,
        }),
      )
      .pipe(Effect.map((output) => output.trim()));
    const user = yield* HostProcess.Username;
    if (user === null) {
      return yield* new EgressSetupError({ detail: "Could not tell which user runs the test." });
    }
    const home = yield* HostProcess.HomeDirectory;
    const hostEnv = yield* HostProcess.Environment;
    const baseEnv = { HOME: home, PATH: `${path.dirname(node)}:${hostEnv.PATH ?? ""}` };
    const asUser = (env: Readonly<Record<string, string>>, argv: ReadonlyArray<string>) => [
      "-n",
      ...userCommandInNetns(NETNS, user, { ...baseEnv, ...env }, argv),
    ];

    const workDir = yield* fs.makeTempDirectoryScoped({ prefix: "mooring-egress-" });
    const logFile = hostEnv.FORK_EGRESS_LOG ?? path.join(workDir, "egress.ndjson");

    yield* Effect.addFinalizer(() => sudoAllIgnoringFailures(netnsTeardownCommands(NETNS)));
    const hostsFile = path.join(workDir, "hosts");
    yield* fs.writeFileString(
      hostsFile,
      netnsHosts(yield* fs.readFileString("/etc/hosts"), yield* HostProcess.Hostname),
    );
    yield* sudoAll(netnsSetupCommands({ name: NETNS, ...PORTS, hostsFile }));

    const sink = yield* spawner.spawn(
      ChildProcess.make(
        "sudo",
        asUser({}, [
          node,
          "scripts/fork-egress-sink.ts",
          "--tcp-port",
          String(PORTS.tcpPort),
          "--dns-port",
          String(PORTS.dnsPort),
          "--udp-port",
          String(PORTS.udpPort),
          "--work-dir",
          workDir,
          "--log-file",
          logFile,
        ]),
        {
          cwd: repoRoot,
          stdin: "ignore",
          stdout: "pipe",
          stderr: "inherit",
          forceKillAfter: "15 seconds",
        },
      ),
    );
    const ready = yield* sink.stdout.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.filter((line) => line.startsWith("ready ")),
      Stream.runHead,
      Effect.timeoutOption("60 seconds"),
      Effect.map(Option.flatten),
    );
    if (Option.isNone(ready)) {
      return yield* new EgressSetupError({ detail: "The egress sink did not start." });
    }
    const caCert = ready.value.slice("ready ".length);
    const readEvents = Effect.fn("forkEgressTest.readEvents")(function* () {
      const lines = (yield* fs.readFileString(logFile)).split("\n").filter((line) => line !== "");
      return lines.map((line) => ({ line, event: decodeEvent(line) }));
    });

    // A positive control: without it, a broken redirect would log nothing and pass.
    yield* exitCodeOf("sudo", asUser({ NODE_EXTRA_CA_CERTS: caCert }, [node, "-e", CANARY_SCRIPT]));
    const canaryRun = (yield* readEvents()).flatMap(({ event }) => Option.toArray(event));
    if (!splitCanary(canaryRun).canarySeen) {
      return yield* new EgressSetupError({
        detail: `The netns does not route traffic to the sink: the log lacks the DNS, TLS and HTTP events of the canary request to ${CANARY_HOST}.`,
      });
    }

    // Chromium and Electron read trust anchors from the user's NSS database on Linux.
    const nssDb = path.join(home, ".pki/nssdb");
    if (!(yield* fs.exists(path.join(nssDb, "cert9.db")))) {
      yield* fs.makeDirectory(nssDb, { recursive: true });
      yield* runOrFail("certutil", ["-d", `sql:${nssDb}`, "-N", "--empty-password"]);
    }
    yield* Effect.addFinalizer(() =>
      Effect.ignore(exitCodeOf("certutil", ["-D", "-d", `sql:${nssDb}`, "-n", NSS_NICKNAME])),
    );
    yield* runOrFail("certutil", [
      "-A",
      "-d",
      `sql:${nssDb}`,
      "-n",
      NSS_NICKNAME,
      "-t",
      "C,,",
      "-i",
      caCert,
    ]);

    const scripts = path.join(repoRoot, "scripts");
    const session = yield* exitCodeOf(
      "sudo",
      asUser(
        {
          NODE_EXTRA_CA_CERTS: caCert,
          T3_SCENARIO_INHERIT_ENV: "NODE_EXTRA_CA_CERTS",
          E2E_TELEMETRY_DISABLED: "1",
        },
        [
          path.join(scripts, "node_modules/.bin/e2e"),
          "run",
          "--target",
          "web",
          "fork-egress-session",
        ],
      ),
      { cwd: scripts },
    );

    const launch = yield* exitCodeOf(
      "sudo",
      asUser({ NODE_EXTRA_CA_CERTS: caCert }, [
        "xvfb-run",
        "-a",
        node,
        "scripts/smoke-desktop-app.ts",
        "--executable",
        electronPath,
        "--app",
        "apps/desktop",
        "--artifacts-dir",
        path.join(workDir, "desktop-launch-check"),
      ]),
      { cwd: repoRoot },
    );

    // The user cannot signal the root-owned sudo; root can. Stopping the sink is best effort: the inner sudo may not relay SIGTERM, and then the scope's forceKillAfter kills it on release. The sink appends each event synchronously, so a failed stop loses nothing logged.
    yield* exitCodeOf("sudo", ["-n", "kill", "-TERM", String(sink.pid)]).pipe(
      Effect.andThen(sink.exitCode.pipe(Effect.timeoutOption("15 seconds"))),
      Effect.ignore,
    );
    const lineOf = new Map<EgressEvent, string>();
    const violations: Array<string> = [];
    for (const { line, event } of yield* readEvents()) {
      yield* Console.log(line);
      if (Option.isNone(event)) violations.push(`undecodable log line: ${line}`);
      else lineOf.set(event.value, line);
    }
    const judged = splitCanary([...lineOf.keys()]).rest;
    for (const violation of judgeEgress(judged)) {
      violations.push(`${violation.reason}: ${lineOf.get(violation.event)}`);
    }
    for (const violation of violations) yield* Console.error(`violation: ${violation}`);
    if (session !== 0) {
      return yield* new EgressSetupError({ detail: `The egress session exited with ${session}.` });
    }
    if (launch !== 0) {
      return yield* new EgressSetupError({
        detail: `The desktop launch check exited with ${launch}.`,
      });
    }
    if (violations.length > 0) {
      return yield* new EgressViolationsError({ count: violations.length });
    }
    yield* Console.log(`fork-egress-test: OK, ${judged.length} event(s), no violations`);
  },
  Effect.scoped,
  (effect) =>
    Effect.mapError(effect, (cause) =>
      cause._tag === "EgressSetupError" || cause._tag === "EgressViolationsError"
        ? cause
        : new EgressSetupError({ detail: cause.message }),
    ),
);

const command = Command.make("fork-egress-test", {}, () => runEgressTest()).pipe(
  Command.withDescription(
    "Run the egress session and the desktop launch check in a Linux network namespace whose only way out is a logging sink, and fail on any traffic outside the allowlist.",
  ),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
