import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import type { EgressEvent } from "./fork-egress-sink.ts";
import { allowlistHostsInForkMd, isAllowedHost, judgeEgress } from "./fork-egress-judge.ts";
import { EGRESS_ALLOWLIST } from "./fork-privacy-policy.ts";

const get = (
  host: string | null,
  target: string,
  headers: Record<string, string> = {},
  bodyBytes = 0,
  method = "GET",
): EgressEvent => ({ kind: "http", tls: true, host, method, target, headers, bodyBytes });

it("matches wildcard entries only on subdomains", () => {
  assert.isTrue(isAllowedHost("fonts.gstatic.com"));
  assert.isFalse(isAllowedHost("gstatic.com"));
  assert.isFalse(isAllowedHost("gstatic.com.evil.test"));
  assert.isTrue(isAllowedHost("raw.githubusercontent.com"));
  assert.isTrue(isAllowedHost("RAW.githubusercontent.com"));
  assert.isFalse(isAllowedHost("ingest.t3.codes"));
});

it("accepts the documented allowlisted traffic", () => {
  assert.deepStrictEqual(
    judgeEgress([
      { kind: "dns", name: "raw.githubusercontent.com", type: "A" },
      { kind: "tls", sni: "raw.githubusercontent.com", handshake: "ok" },
      get(
        "raw.githubusercontent.com",
        "/pingdotgg/t3code/main/apps/server/src/provider/model-manifest.json",
        {
          accept: "*/*",
          "user-agent": "node",
          "accept-encoding": "gzip, deflate",
          "sec-fetch-mode": "cors",
        },
      ),
      get("www.google.com", "/s2/favicons?domain=example.com&sz=32"),
      get("registry.npmjs.org", "/x/latest", {
        "if-none-match": '"0123456789abcdef0123456789abcdef"',
      }),
      get("registry.npmjs.org", "/", {
        accept: "application/json",
        "sec-ch-ua-platform": '"macOS"',
        host: "registry.npmjs.org",
      }),
      { kind: "dns", name: "app.localhost", type: "A" },
    ]),
    [],
  );
});

it("flags each kind of violation once", () => {
  const cases: Array<[string, EgressEvent]> = [
    ["dns", { kind: "dns", name: "ingest.t3.codes", type: "A" }],
    ["tls without sni", { kind: "tls", sni: null, handshake: "ok" }],
    ["failed handshake", { kind: "tls", sni: "raw.githubusercontent.com", handshake: "failed" }],
    ["post", get("registry.npmjs.org", "/", {}, 0, "POST")],
    ["body", get("registry.npmjs.org", "/", {}, 2)],
    ["device header", get("registry.npmjs.org", "/", { "x-device-id": "1" })],
    ["traceparent", get("registry.npmjs.org", "/", { traceparent: "00-abc-def-01" })],
    ["cookie", get("registry.npmjs.org", "/", { cookie: "a=b" })],
    ["query param", get("registry.npmjs.org", "/?distinct_id=x")],
    [
      "uuid header value",
      get("registry.npmjs.org", "/", { "x-note": "550e8400-e29b-41d4-a716-446655440000" }),
    ],
    ["query value", get("registry.npmjs.org", "/?q=0123456789abcdef0123456789abcdef")],
    ["null host", get(null, "/")],
    ["unlisted host", get("ingest.t3.codes", "/")],
    ["tcp", { kind: "tcp", firstBytesHex: "00" }],
    ["udp", { kind: "udp", bytes: 4 }],
  ];
  for (const [name, event] of cases) {
    assert.strictEqual(judgeEgress([event]).length, 1, name);
  }
});

it("flags ID-like names in camelCase, kebab-case and short forms", () => {
  for (const name of [
    "deviceId",
    "userId",
    "sessionId",
    "anonymousId",
    "clientDevice",
    "uid",
    "cid",
    "machine_id",
  ]) {
    assert.strictEqual(judgeEgress([get("registry.npmjs.org", `/?${name}=abc`)]).length, 1, name);
  }
  for (const name of ["X-Device-Id", "x-uid", "x-anonymous-user", "x-machine"]) {
    assert.strictEqual(
      judgeEgress([get("registry.npmjs.org", "/", { [name]: "1" })]).length,
      1,
      name,
    );
  }
});

it("leaves default browser and undici headers and plain query names alone", () => {
  const headers = Object.fromEntries(
    [
      "accept",
      "accept-encoding",
      "accept-language",
      "user-agent",
      "sec-fetch-site",
      "sec-fetch-mode",
      "sec-fetch-dest",
      "sec-fetch-user",
      "sec-ch-ua",
      "sec-ch-ua-mobile",
      "sec-ch-ua-platform",
      "priority",
      "if-none-match",
      "if-modified-since",
      "cache-control",
      "pragma",
      "connection",
      "referer",
      "origin",
      "range",
      "upgrade-insecure-requests",
    ].map((name) => [name, "x"]),
  );
  assert.deepStrictEqual(
    judgeEgress([
      get("www.google.com", "/s2/favicons?domain=example.com&sz=32", headers),
      get("open-vsx.org", "/api/-/search?query=theme&size=20&ids=&width=3&valid=1"),
    ]),
    [],
  );
});

it.effect("the allowlist matches table A of the outbound calls", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const outboundCalls = yield* fs.readFileString(
      path.join(import.meta.dirname, "..", "docs", "fork", "outbound-calls.md"),
    );
    assert.deepStrictEqual(allowlistHostsInForkMd(outboundCalls), [...EGRESS_ALLOWLIST].sort());
  }).pipe(Effect.provide(NodeServices.layer)),
);
