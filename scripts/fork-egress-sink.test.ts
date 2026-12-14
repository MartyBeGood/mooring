// oxlint-disable effecttsgo/node-builtin-import -- the tests drive the sink with raw Node sockets and clients
import * as NodeDgram from "node:dgram";
import * as NodeHttp from "node:http";
import * as NodeHttps from "node:https";
import * as NodeNet from "node:net";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { startSink, type EgressEvent } from "./fork-egress-sink.ts";

const withSink = <A, E>(
  body: (sink: Effect.Success<ReturnType<typeof startSink>>) => Effect.Effect<A, E>,
  expectedLines: number,
  exact = true,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const workDir = yield* fs.makeTempDirectoryScoped({ prefix: "fork-egress-sink-test-" });
    const logFile = path.join(workDir, "egress.ndjson");
    const events: Array<EgressEvent> = [];
    const result = yield* Effect.scoped(
      Effect.gen(function* () {
        const sink = yield* startSink({ tcpPort: 0, dnsPort: 0, udpPort: 0, workDir, logFile });
        const value = yield* body(sink);
        for (let index = 0; index < expectedLines; index++) {
          events.push(yield* sink.takeEvent);
        }
        return value;
      }),
    );
    const logged: Array<EgressEvent> = (yield* fs.readFileString(logFile))
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    assert.deepStrictEqual(exact ? logged : logged.slice(0, events.length), events);
    return { result, events, logged };
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

const request = (
  module: typeof NodeHttp | typeof NodeHttps,
  options: NodeHttps.RequestOptions,
  body?: string,
) =>
  Effect.callback<number, Error>((resume) => {
    const req = module.request({ host: "127.0.0.1", agent: false, ...options }, (res) => {
      res.resume();
      res.on("end", () => resume(Effect.succeed(res.statusCode ?? 0)));
    });
    req.on("error", (error) => resume(Effect.fail(error)));
    req.end(body);
  });

const rawTcp = (port: number, payload?: string) =>
  Effect.callback<string>((resume) => {
    let received = "";
    const socket = NodeNet.connect({ host: "127.0.0.1", port }, () => {
      if (payload === undefined) socket.end();
      else socket.write(payload);
    });
    socket.on("data", (chunk) => {
      received += chunk.toString("latin1");
    });
    socket.on("error", () => {});
    socket.on("close", () => resume(Effect.succeed(received)));
  });

const connectAndWrite = (port: number, payload: string, awaitReply: boolean) =>
  Effect.callback<NodeNet.Socket>((resume) => {
    const socket = NodeNet.connect({ host: "127.0.0.1", port }, () => {
      socket.write(payload, () => {
        if (!awaitReply) resume(Effect.succeed(socket));
      });
    });
    socket.once("data", () => resume(Effect.succeed(socket)));
    socket.on("error", () => {});
  });

const udp = (port: number, payload: Buffer, awaitReply: boolean) =>
  Effect.callback<Buffer | undefined>((resume) => {
    const socket = NodeDgram.createSocket("udp4");
    socket.on("message", (message) => {
      socket.close();
      resume(Effect.succeed(message));
    });
    socket.send(payload, port, "127.0.0.1", () => {
      if (!awaitReply) {
        socket.close();
        resume(Effect.undefined);
      }
    });
  });

const dnsQuery = (name: string, type: number) =>
  Buffer.concat([
    Buffer.from([0x12, 0x34, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0]),
    ...name
      .split(".")
      .map((label) => Buffer.concat([Buffer.from([label.length]), Buffer.from(label)])),
    Buffer.from([0, type >> 8, type & 0xff, 0, 1]),
  ]);

it.live("logs a plain HTTP request and answers 503", () =>
  Effect.gen(function* () {
    const { result, events } = yield* withSink(
      (sink) =>
        request(
          NodeHttp,
          {
            port: sink.tcpPort,
            method: "POST",
            path: "/e?distinct_id=abc",
            headers: { host: "ingest.example.test:80" },
          },
          "x=1",
        ),
      1,
    );
    assert.strictEqual(result, 503);
    const [event] = events;
    assert(event?.kind === "http");
    assert.deepInclude(event, {
      tls: false,
      host: "ingest.example.test",
      method: "POST",
      target: "/e?distinct_id=abc",
      bodyBytes: 3,
    });
    assert.strictEqual(event.headers["host"], "ingest.example.test:80");
  }),
);

it.live("terminates TLS with a per-SNI certificate the client verifies", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { result, events } = yield* withSink(
      (sink) =>
        Effect.gen(function* () {
          const ca = yield* fs.readFileString(sink.caCertPath);
          return yield* request(NodeHttps, {
            port: sink.tcpPort,
            servername: "raw.githubusercontent.com",
            ca,
            path: "/x",
            headers: { host: "raw.githubusercontent.com" },
          });
        }).pipe(Effect.orDie),
      2,
    );
    assert.strictEqual(result, 503);
    assert.deepStrictEqual(events[0], {
      kind: "tls",
      sni: "raw.githubusercontent.com",
      handshake: "ok",
    });
    assert.deepInclude(events[1], {
      kind: "http",
      tls: true,
      host: "raw.githubusercontent.com",
      method: "GET",
      target: "/x",
    });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.live("logs a failed handshake when the client rejects the CA", () =>
  Effect.gen(function* () {
    const { result, events } = yield* withSink(
      (sink) =>
        request(NodeHttps, {
          port: sink.tcpPort,
          servername: "raw.githubusercontent.com",
          path: "/x",
        }).pipe(Effect.flip),
      1,
    );
    assert.instanceOf(result, Error);
    assert.deepStrictEqual(events, [
      { kind: "tls", sni: "raw.githubusercontent.com", handshake: "failed" },
    ]);
  }),
);

it.live("logs a TCP client that connects and closes at once", () =>
  Effect.gen(function* () {
    const { events } = yield* withSink((sink) => rawTcp(sink.tcpPort), 1);
    assert.deepStrictEqual(events, [{ kind: "tcp", firstBytesHex: "" }]);
  }),
);

it.live("logs the first bytes of non-HTTP TCP traffic", () =>
  Effect.gen(function* () {
    const { events } = yield* withSink((sink) => rawTcp(sink.tcpPort, "SSH-2.0-test\r\n"), 1);
    const [event] = events;
    assert(event?.kind === "tcp");
    assert.isTrue(event.firstBytesHex.startsWith("5353482d"));
  }),
);

it.live("logs a DNS question and answers A with 198.18.0.1", () =>
  Effect.gen(function* () {
    const { result, events } = yield* withSink(
      (sink) => udp(sink.dnsPort, dnsQuery("ingest.t3.codes", 1), true),
      1,
    );
    assert.deepStrictEqual(events, [{ kind: "dns", name: "ingest.t3.codes", type: "A" }]);
    assert.deepStrictEqual([...result!.subarray(-4)], [198, 18, 0, 1]);
    assert.strictEqual(result!.readUInt16BE(0), 0x1234);
    assert.strictEqual(result!.readUInt16BE(6), 1);
  }),
);

it.live("logs a UDP datagram by size", () =>
  Effect.gen(function* () {
    const { events } = yield* withSink((sink) => udp(sink.udpPort, Buffer.from("hello"), false), 1);
    assert.deepStrictEqual(events, [{ kind: "udp", bytes: 5 }]);
  }),
);

it.live("logs an HTTP CONNECT request and refuses it", () =>
  Effect.gen(function* () {
    const { result, events } = yield* withSink(
      (sink) =>
        rawTcp(sink.tcpPort, "CONNECT evil.test:443 HTTP/1.1\r\nHost: evil.test:443\r\n\r\n"),
      1,
    );
    assert.isTrue(result.startsWith("HTTP/1.1 503"));
    assert.deepStrictEqual(events, [
      {
        kind: "http",
        tls: false,
        host: "evil.test",
        method: "CONNECT",
        target: "evil.test:443",
        headers: { host: "evil.test:443" },
        bodyBytes: 0,
      },
    ]);
  }),
);

it.live("logs the first bytes of HTTP whose headers never finish", () =>
  Effect.gen(function* () {
    const { events } = yield* withSink(
      (sink) =>
        Effect.gen(function* () {
          const partial = yield* connectAndWrite(
            sink.tcpPort,
            "GET /x?id=1 HTTP/1.1\r\nHost: evil.test\r\n",
            false,
          );
          yield* request(NodeHttp, { port: sink.tcpPort, path: "/done" }).pipe(Effect.orDie);
          partial.resetAndDestroy();
        }),
      2,
    );
    assert.deepInclude(events[0], { kind: "http", target: "/done" });
    const [, partial] = events;
    assert(partial?.kind === "tcp");
    assert.strictEqual(
      Buffer.from(partial.firstBytesHex, "hex").toString("latin1"),
      "GET /x?id=1 HTTP/1.1\r\nHost: evil.test\r\n".slice(0, 32),
    );
  }),
);

it.live("logs in-flight requests when the sink shuts down", () =>
  Effect.gen(function* () {
    const { logged } = yield* withSink(
      (sink) =>
        connectAndWrite(
          sink.tcpPort,
          "POST /up HTTP/1.1\r\nHost: up.example.test\r\nContent-Length: 100\r\nExpect: 100-continue\r\n\r\nabc",
          true,
        ),
      0,
      false,
    );
    assert.strictEqual(logged.length, 1);
    assert.deepInclude(logged[0], {
      kind: "http",
      host: "up.example.test",
      method: "POST",
      target: "/up",
      bodyBytes: 3,
    });
  }),
);
