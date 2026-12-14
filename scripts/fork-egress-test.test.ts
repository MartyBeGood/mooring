import { assert, it } from "@effect/vitest";

import type { EgressEvent } from "./fork-egress-sink.ts";
import {
  CANARY_HOST,
  netnsHosts,
  netnsSetupCommands,
  netnsTeardownCommands,
  splitCanary,
  userCommandInNetns,
} from "./fork-egress-test.ts";

it("sets up a namespace whose only way out is the sink", () => {
  const exec = ["ip", "netns", "exec", "t"];
  const nat = (tool: string, ...rule: Array<string>) => [
    ...exec,
    tool,
    "-t",
    "nat",
    "-A",
    "OUTPUT",
    ...rule,
  ];
  const redirects = (tool: string, linkLocal: string) => [
    nat(tool, "-p", "udp", "--dport", "53", "-j", "REDIRECT", "--to-ports", "2"),
    nat(tool, "-d", linkLocal, "-j", "RETURN"),
    nat(
      tool,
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
      "1",
    ),
    nat(
      tool,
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
      "3",
    ),
  ];

  assert.deepStrictEqual(
    netnsSetupCommands({
      name: "t",
      tcpPort: 1,
      dnsPort: 2,
      udpPort: 3,
      hostsFile: "/tmp/w/hosts",
    }),
    [
      ["ip", "netns", "add", "t"],
      [...exec, "ip", "link", "set", "lo", "up"],
      [...exec, "ip", "link", "add", "dummy0", "type", "dummy"],
      [...exec, "ip", "link", "set", "dummy0", "up"],
      [...exec, "ip", "addr", "add", "10.203.0.1/32", "dev", "dummy0"],
      [...exec, "ip", "-6", "addr", "add", "fd00:203::1/128", "dev", "dummy0", "nodad"],
      [...exec, "ip", "route", "add", "default", "dev", "dummy0"],
      [...exec, "ip", "-6", "route", "add", "default", "dev", "dummy0"],
      ...redirects("iptables", "169.254.0.0/16"),
      ...redirects("ip6tables", "fe80::/10"),
      ["mkdir", "-p", "/etc/netns/t"],
      ["sh", "-c", "printf 'nameserver 192.0.2.53\\n' > /etc/netns/t/resolv.conf"],
      ["sh", "-c", "printf 'hosts: files dns\\n' > /etc/netns/t/nsswitch.conf"],
      ["install", "-m", "644", "/tmp/w/hosts", "/etc/netns/t/hosts"],
    ],
  );
});

it("tears the namespace and its resolver files down", () => {
  assert.deepStrictEqual(netnsTeardownCommands("t"), [
    ["ip", "netns", "delete", "t"],
    ["rm", "-rf", "/etc/netns/t"],
  ]);
});

it("runs a command in the namespace as the user with only the given environment", () => {
  assert.deepStrictEqual(
    userCommandInNetns("t", "alice", { HOME: "/home/alice", PATH: "/bin" }, ["node", "x.ts"]),
    [
      "ip",
      "netns",
      "exec",
      "t",
      "sudo",
      "-u",
      "alice",
      "--",
      "env",
      "-i",
      "HOME=/home/alice",
      "PATH=/bin",
      "node",
      "x.ts",
    ],
  );
});

it("maps the runner's hostname and its first label to loopback in the namespace hosts file", () => {
  assert.strictEqual(
    netnsHosts("127.0.0.1 localhost", "runner.example.internal"),
    [
      "127.0.0.1 localhost",
      "127.0.1.1 runner.example.internal runner",
      "::1 runner.example.internal runner",
      "",
    ].join("\n"),
  );
});

it("keeps the hosts file as it is when loopback already names the host", () => {
  const hosts = "127.0.0.1 localhost\n127.0.1.1\trunner.example.internal runner # pinned\n";
  assert.strictEqual(netnsHosts(hosts, "runner.example.internal"), hosts);
});

it("moves the host's names off an address the namespace does not have", () => {
  assert.strictEqual(
    netnsHosts(
      "127.0.0.1 localhost\n10.1.0.4\trunner.example.internal runner # pinned\n10.1.0.5 runner other\n",
      "runner.example.internal",
    ),
    "127.0.0.1 localhost\n10.1.0.5 other\n127.0.1.1 runner.example.internal runner\n::1 runner.example.internal runner\n",
  );
});

it("adds only the names the hosts file lacks and ignores names in comments", () => {
  assert.strictEqual(
    netnsHosts("# runner\n127.0.0.1 localhost runner\n", "runner"),
    "# runner\n127.0.0.1 localhost runner\n",
  );
  assert.strictEqual(
    netnsHosts("127.0.0.1 localhost\n# runner.lan\n", "runner.lan"),
    "127.0.0.1 localhost\n# runner.lan\n127.0.1.1 runner.lan runner\n::1 runner.lan runner\n",
  );
});

it("needs the canary's DNS, TLS and HTTP events and leaves them out of the judged events", () => {
  const canaryHttp = (tls: boolean): EgressEvent => ({
    kind: "http",
    tls,
    host: CANARY_HOST,
    method: "GET",
    target: "/",
    headers: {},
    bodyBytes: 0,
  });
  const canary: ReadonlyArray<EgressEvent> = [
    { kind: "dns", name: CANARY_HOST, type: "A" },
    { kind: "dns", name: CANARY_HOST, type: "AAAA" },
    canaryHttp(false),
    { kind: "tls", sni: CANARY_HOST, handshake: "ok" },
    canaryHttp(true),
  ];
  const other: ReadonlyArray<EgressEvent> = [
    { kind: "dns", name: "raw.githubusercontent.com", type: "A" },
    { kind: "udp", bytes: 4 },
  ];

  assert.deepStrictEqual(splitCanary([other[0]!, ...canary, other[1]!]), {
    canarySeen: true,
    rest: other,
  });
  assert.deepStrictEqual(splitCanary(other), { canarySeen: false, rest: other });
  for (const missing of [0, 2, 3, 4]) {
    const events = canary.filter(
      (_, index) => index !== missing && !(missing === 0 && index === 1),
    );
    assert.isFalse(splitCanary(events).canarySeen, `without event ${missing}`);
  }
  const failedTls = canary.map((event) =>
    event.kind === "tls" ? { ...event, handshake: "failed" as const } : event,
  );
  assert.isFalse(splitCanary(failedTls).canarySeen, "failed handshake");
});
