// oxlint-disable effecttsgo/node-builtin-import -- serves a real HTTP request over a unix socket.
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as SourceControlHost from "@t3tools/source-control-core/server/SourceControlHost";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { FetchHttpClient, HttpClient } from "effect/http";

import * as GitHubHttpClient from "./GitHubHttpClient.ts";

it.effect("sends no trace headers over the gh socket", () =>
  Effect.gen(function* () {
    const socketPath = NodePath.join(
      NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "gh-http-")),
      "gh.sock",
    );
    const seen: Array<NodeHttp.IncomingHttpHeaders> = [];
    const server = NodeHttp.createServer((req, res) => {
      seen.push(req.headers);
      res.end("ok");
    });
    yield* Effect.acquireRelease(
      Effect.callback<void>((resume) => {
        server.listen(socketPath, () => resume(Effect.void));
      }),
      () => Effect.sync(() => server.close()),
    );
    const host = {
      process: { run: () => Effect.succeed({ stdout: `${socketPath}\n` }) },
    } as unknown as SourceControlHost.SourceControlHost["Service"];
    const layer = GitHubHttpClient.layer.pipe(
      Layer.provide(Layer.succeed(SourceControlHost.SourceControlHost, host)),
      Layer.provide(FetchHttpClient.layer),
    );
    yield* Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      yield* client.get("https://api.github.com/user").pipe(Effect.withSpan("outer"));
    }).pipe(Effect.provide(layer));
    assert.lengthOf(seen, 1);
    assert.isUndefined(seen[0]!.traceparent);
    assert.isUndefined(seen[0]!.b3);
  }).pipe(Effect.scoped),
);
