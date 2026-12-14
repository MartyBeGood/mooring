#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import -- a transparent sink needs raw TCP, TLS, HTTP and UDP sockets, and synchronous appends keep the log ordered
import * as NodeDgram from "node:dgram";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeNet from "node:net";
import * as NodeTls from "node:tls";

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Command, Flag } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

export const EgressEvent = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("dns"), name: Schema.String, type: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal("tls"),
    sni: Schema.NullOr(Schema.String),
    handshake: Schema.Literals(["ok", "failed"]),
  }),
  Schema.Struct({
    kind: Schema.Literal("http"),
    tls: Schema.Boolean,
    host: Schema.NullOr(Schema.String),
    method: Schema.String,
    target: Schema.String,
    headers: Schema.Record(Schema.String, Schema.String),
    bodyBytes: Schema.Number,
  }),
  Schema.Struct({ kind: Schema.Literal("tcp"), firstBytesHex: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("udp"), bytes: Schema.Number }),
]);
export type EgressEvent = typeof EgressEvent.Type;

export class SinkError extends Schema.TaggedError<SinkError>()("SinkError", {
  detail: Schema.String,
}) {
  override get message(): string {
    return `Egress sink failed: ${this.detail}`;
  }
}

const IDLE_MS = 5_000;
const FIRST_BYTES = 32;
const SINKHOLE_A = [198, 18, 0, 1];
const DEFAULT_CERT_NAME = "egress-sink.invalid";
const DNS_NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;
const HTTP_REQUEST_LINE = /^[A-Z]+ \S/;
const EVENT_BUFFER = 1024;

interface Connection {
  first: Buffer;
  logged: boolean;
  settled: boolean;
  pending: (() => void) | undefined;
}

const DNS_TYPES: Record<number, string> = { 1: "A", 28: "AAAA" };

function parseDnsQuestion(
  message: Buffer,
): { readonly name: string; readonly type: number; readonly end: number } | undefined {
  if (message.length < 12 || message.readUInt16BE(4) === 0) return undefined;
  const labels: Array<string> = [];
  let offset = 12;
  for (;;) {
    const length = message[offset];
    if (length === undefined || length > 63) return undefined;
    offset += 1;
    if (length === 0) break;
    if (offset + length > message.length) return undefined;
    labels.push(message.toString("latin1", offset, offset + length));
    offset += length;
  }
  if (offset + 4 > message.length) return undefined;
  return {
    name: labels.join(".").toLowerCase(),
    type: message.readUInt16BE(offset),
    end: offset + 4,
  };
}

function dnsAnswer(query: Buffer, question: { readonly type: number; readonly end: number }) {
  const answersA = question.type === 1;
  const header = Buffer.alloc(12);
  header.writeUInt16BE(query.readUInt16BE(0), 0);
  header.writeUInt16BE(0x8080 | (query.readUInt16BE(2) & 0x7900), 2);
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(answersA ? 1 : 0, 6);
  const answer = answersA
    ? Buffer.from([0xc0, 0x0c, 0, 1, 0, 1, 0, 0, 0, 5, 0, 4, ...SINKHOLE_A])
    : Buffer.alloc(0);
  return Buffer.concat([header, query.subarray(12, question.end), answer]);
}

const hostWithoutPort = (host: string | undefined) => {
  if (host === undefined) return null;
  const lower = host.toLowerCase();
  return lower.startsWith("[")
    ? lower.slice(0, lower.indexOf("]") + 1)
    : lower.replace(/:\d*$/, "");
};

const headersOf = (rawHeaders: ReadonlyArray<string>) => {
  const headers: Record<string, string> = {};
  for (let index = 0; index + 1 < rawHeaders.length; index += 2) {
    const name = rawHeaders[index]!.toLowerCase();
    const value = rawHeaders[index + 1]!;
    headers[name] = name in headers ? `${headers[name]}, ${value}` : value;
  }
  return headers;
};

const openssl = (args: ReadonlyArray<string>) =>
  Effect.scoped(
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const child = yield* spawner.spawn(
        ChildProcess.make("openssl", args, { stdin: "ignore", stdout: "ignore", stderr: "pipe" }),
      );
      const [stderr, exitCode] = yield* Effect.all(
        [Stream.mkString(Stream.decodeText(child.stderr)), child.exitCode],
        { concurrency: 2 },
      );
      if (Number(exitCode) !== 0) {
        return yield* new SinkError({ detail: `openssl ${args[0]} failed: ${stderr.trim()}` });
      }
    }),
  );

const makeCertificates = Effect.fn("makeCertificates")(function* (workDir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const certDir = path.join(workDir, "egress-sink-certs");
  yield* fs.makeDirectory(certDir, { recursive: true });
  const caKey = path.join(certDir, "ca.key");
  const caCert = path.join(certDir, "ca.pem");
  const caConfig = path.join(certDir, "ca.cnf");
  const leafKey = path.join(certDir, "leaf.key");
  yield* fs.writeFileString(
    caConfig,
    [
      "[req]",
      "distinguished_name = dn",
      "prompt = no",
      "[dn]",
      "CN = Mooring egress sink CA",
      "[v3_ca]",
      "basicConstraints = critical,CA:TRUE",
      "keyUsage = critical,keyCertSign,cRLSign",
      "subjectKeyIdentifier = hash",
      "",
    ].join("\n"),
  );
  yield* openssl(["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", caKey]);
  yield* openssl(["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", leafKey]);
  yield* openssl([
    "req",
    "-x509",
    "-new",
    "-sha256",
    "-days",
    "7",
    "-key",
    caKey,
    "-out",
    caCert,
    "-config",
    caConfig,
    "-extensions",
    "v3_ca",
  ]);
  const caPem = yield* fs.readFileString(caCert);
  const leafKeyPem = yield* fs.readFileString(leafKey);
  let issued = 0;

  const issueLeaf = Effect.fn("issueLeaf")(function* (name: string) {
    issued += 1;
    const base = path.join(certDir, `leaf-${issued}`);
    yield* fs.writeFileString(
      `${base}.cnf`,
      [
        "[req]",
        "distinguished_name = dn",
        "prompt = no",
        "[dn]",
        `CN = ${name}`,
        "[leaf]",
        `subjectAltName = DNS:${name}`,
        "basicConstraints = CA:FALSE",
        "extendedKeyUsage = serverAuth",
        "",
      ].join("\n"),
    );
    yield* openssl([
      "req",
      "-new",
      "-key",
      leafKey,
      "-out",
      `${base}.csr`,
      "-config",
      `${base}.cnf`,
    ]);
    yield* openssl([
      "x509",
      "-req",
      "-sha256",
      "-days",
      "7",
      "-in",
      `${base}.csr`,
      "-CA",
      caCert,
      "-CAkey",
      caKey,
      "-set_serial",
      String(issued),
      "-extfile",
      `${base}.cnf`,
      "-extensions",
      "leaf",
      "-out",
      `${base}.pem`,
    ]);
    return { cert: `${yield* fs.readFileString(`${base}.pem`)}${caPem}`, key: leafKeyPem };
  });

  return { caCert, issueLeaf };
});

const listen = (server: NodeNet.Server, port: number) =>
  Effect.callback<number, SinkError>((resume) => {
    server.once("error", (error) => resume(Effect.fail(new SinkError({ detail: error.message }))));
    server.listen({ port, host: "::" }, () =>
      resume(Effect.succeed((server.address() as NodeNet.AddressInfo).port)),
    );
  });

const bind = (socket: NodeDgram.Socket, port: number, address = "::") =>
  Effect.callback<number, SinkError>((resume) => {
    socket.once("error", (error) => resume(Effect.fail(new SinkError({ detail: error.message }))));
    socket.bind({ port, address }, () => resume(Effect.succeed(socket.address().port)));
  });

export const startSink = Effect.fn("startSink")(
  function* (options: {
    readonly tcpPort: number;
    readonly dnsPort: number;
    readonly udpPort: number;
    readonly workDir: string;
    readonly logFile: string;
  }) {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.makeDirectory(options.workDir, { recursive: true });
    yield* fs.writeFileString(options.logFile, "", { flag: "a" });
    const { caCert, issueLeaf } = yield* makeCertificates(options.workDir);
    const services = yield* Effect.context<
      FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
    >();
    const events = yield* Queue.sliding<EgressEvent>(EVENT_BUFFER);

    const log = (event: EgressEvent, connection?: Connection) => {
      NodeFS.appendFileSync(options.logFile, `${JSON.stringify(event)}\n`);
      Queue.offerUnsafe(events, event);
      if (connection) connection.logged = true;
    };

    const contexts = new Map<string, Promise<NodeTls.SecureContext>>();
    const secureContextFor = (name: string) => {
      let secureContext = contexts.get(name);
      if (secureContext === undefined) {
        secureContext = Effect.runPromiseWith(services)(issueLeaf(name)).then(
          NodeTls.createSecureContext,
        );
        secureContext.catch(() => contexts.delete(name));
        contexts.set(name, secureContext);
      }
      return secureContext;
    };
    const defaultLeaf = yield* issueLeaf(DEFAULT_CERT_NAME);

    const connections = new Map<NodeNet.Socket, Connection>();
    const connectionOf = (socket: unknown) => {
      const { _parent } = socket as { _parent?: NodeNet.Socket };
      return connections.get(socket as NodeNet.Socket) ?? (_parent && connections.get(_parent));
    };
    const settle = (connection: Connection) => {
      if (connection.settled) return;
      connection.settled = true;
      connection.pending?.();
      if (!connection.logged) {
        log({ kind: "tcp", firstBytesHex: connection.first.toString("hex") }, connection);
      }
    };

    const httpServer = NodeHttp.createServer((req, res) => {
      const connection = connectionOf(req.socket);
      let bodyBytes = 0;
      let logged = false;
      const finish = () => {
        if (logged) return;
        logged = true;
        if (connection?.pending === finish) connection.pending = undefined;
        log(
          {
            kind: "http",
            tls: req.socket instanceof NodeTls.TLSSocket,
            host: hostWithoutPort(req.headers.host),
            method: req.method ?? "",
            target: req.url ?? "",
            headers: headersOf([...req.rawHeaders, ...req.rawTrailers]),
            bodyBytes: bodyBytes + req.readableLength,
          },
          connection,
        );
      };
      if (connection) connection.pending = finish;
      req.on("data", (chunk: Buffer) => {
        bodyBytes += chunk.length;
      });
      req.on("end", () => {
        finish();
        res.writeHead(503, { connection: "close", "content-length": "0" }).end();
      });
      req.on("close", finish);
    });
    httpServer.on(
      "connect",
      (req: NodeHttp.IncomingMessage, socket: NodeNet.Socket, head: Buffer) => {
        log(
          {
            kind: "http",
            tls: socket instanceof NodeTls.TLSSocket,
            host: hostWithoutPort(req.headers.host ?? req.url),
            method: req.method ?? "CONNECT",
            target: req.url ?? "",
            headers: headersOf(req.rawHeaders),
            bodyBytes: head.length,
          },
          connectionOf(socket),
        );
        socket.end(
          "HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
        );
      },
    );
    httpServer.on("clientError", (error: Error & { code?: string; rawPacket?: Buffer }, socket) => {
      if (error.code?.startsWith("HPE_")) {
        log(
          {
            kind: "tcp",
            firstBytesHex: error.rawPacket?.subarray(0, FIRST_BYTES).toString("hex") ?? "",
          },
          connectionOf(socket),
        );
      }
      socket.destroy();
    });

    const sniOf = (socket: NodeTls.TLSSocket) => {
      const servername = (socket as NodeTls.TLSSocket & { servername?: string | false }).servername;
      return typeof servername === "string" && servername !== "" ? servername.toLowerCase() : null;
    };
    const tlsServer = NodeTls.createServer({
      ...defaultLeaf,
      ALPNProtocols: ["http/1.1"],
      SNICallback: (servername, callback) => {
        const name = servername.toLowerCase();
        if (name.length > 253 || !DNS_NAME.test(name)) {
          callback(new Error(`refusing to issue a certificate for ${JSON.stringify(servername)}`));
          return;
        }
        secureContextFor(name).then(
          (secureContext) => callback(null, secureContext),
          (error: unknown) => callback(error instanceof Error ? error : new Error(String(error))),
        );
      },
    });
    tlsServer.on("secureConnection", (socket) => {
      log({ kind: "tls", sni: sniOf(socket), handshake: "ok" }, connectionOf(socket));
      httpServer.emit("connection", socket);
    });
    tlsServer.on("tlsClientError", (_error, socket) => {
      log({ kind: "tls", sni: sniOf(socket), handshake: "failed" }, connectionOf(socket));
      socket.destroy();
    });

    const tcpServer = NodeNet.createServer((socket) => {
      const connection: Connection = {
        first: Buffer.alloc(0),
        logged: false,
        settled: false,
        pending: undefined,
      };
      connections.set(socket, connection);
      socket.on("error", () => {});
      socket.on("close", () =>
        setImmediate(() => {
          settle(connection);
          connections.delete(socket);
        }),
      );
      socket.setTimeout(IDLE_MS, () => socket.destroy());
      socket.once("data", (chunk: Buffer) => {
        connection.first = chunk.subarray(0, FIRST_BYTES);
        socket.setTimeout(0);
        socket.pause();
        socket.unshift(chunk);
        if (chunk[0] === 0x16) {
          tlsServer.emit("connection", socket);
        } else if (HTTP_REQUEST_LINE.test(chunk.toString("latin1", 0, 32))) {
          httpServer.emit("connection", socket);
          socket.resume();
        } else {
          settle(connection);
          socket.destroy();
        }
      });
    });

    // REDIRECT sends the netns resolver's queries to 127.0.0.1; a wildcard socket would answer from the dummy address, conntrack would not map that back to the nameserver, and the resolver would drop it.
    const dnsSocket = NodeDgram.createSocket({ type: "udp4" });
    dnsSocket.on("message", (message, remote) => {
      const question = parseDnsQuestion(message);
      if (question === undefined) {
        log({ kind: "udp", bytes: message.length });
        return;
      }
      log({
        kind: "dns",
        name: question.name,
        type: DNS_TYPES[question.type] ?? String(question.type),
      });
      dnsSocket.send(dnsAnswer(message, question), remote.port, remote.address);
    });
    const udpSocket = NodeDgram.createSocket({ type: "udp6", ipv6Only: false });
    udpSocket.on("message", (message) => log({ kind: "udp", bytes: message.length }));

    const tcpPort = yield* Effect.acquireRelease(listen(tcpServer, options.tcpPort), () =>
      Effect.callback<void>((resume) => {
        for (const [socket, connection] of connections) {
          settle(connection);
          socket.destroy();
        }
        tcpServer.close(() => resume(Effect.void));
      }),
    );
    const dnsPort = yield* Effect.acquireRelease(
      bind(dnsSocket, options.dnsPort, "127.0.0.1"),
      () =>
        Effect.callback<void>((resume) => {
          dnsSocket.close(() => resume(Effect.void));
        }),
    );
    const udpPort = yield* Effect.acquireRelease(bind(udpSocket, options.udpPort), () =>
      Effect.callback<void>((resume) => {
        udpSocket.close(() => resume(Effect.void));
      }),
    );

    return { caCertPath: caCert, tcpPort, dnsPort, udpPort, takeEvent: Queue.take(events) };
  },
  (effect) =>
    Effect.mapError(effect, (cause) =>
      cause._tag === "SinkError" ? cause : new SinkError({ detail: cause.message }),
    ),
);

const command = Command.make(
  "fork-egress-sink",
  {
    tcpPort: Flag.Int("tcp-port"),
    dnsPort: Flag.Int("dns-port"),
    udpPort: Flag.Int("udp-port"),
    workDir: Flag.String("work-dir"),
    logFile: Flag.String("log-file"),
  },
  Effect.fn("forkEgressSink")(function* (options) {
    const sink = yield* startSink(options);
    yield* Console.log(`ready ${sink.caCertPath}`);
    return yield* Effect.never;
  }, Effect.scoped),
).pipe(
  Command.withDescription(
    "Log every outbound DNS query, TCP, TLS, HTTP and UDP exchange redirected to it as NDJSON.",
  ),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
