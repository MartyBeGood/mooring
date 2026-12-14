import { createPackage } from "@electron/asar";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { scanArtifact, scanText } from "./fork-scan-artifacts.ts";

it("finds denied strings case-insensitively", () => {
  assert.deepStrictEqual(
    scanText("x https://ingest.t3.codes/e y").map((finding) => finding.pattern),
    ["t3.codes"],
  );
  assert.deepStrictEqual(
    scanText("new PostHog(key)").map((finding) => finding.pattern),
    ["posthog"],
  );
  assert.deepStrictEqual(
    scanText("fetch('https://clerk.example.dev')").map((finding) => finding.pattern),
    ["clerk."],
  );
});

it("an exception covers only its own occurrence", () => {
  const findings = scanText("a https://t3.codes/download b https://ingest.t3.codes c", {
    patterns: ["t3.codes"],
    exceptions: [{ text: "https://t3.codes/download" }],
  });
  assert.strictEqual(findings.length, 1);
  assert.include(findings[0]!.context, "ingest");
});

it("the seeded exception allows only the local trace collector", () => {
  assert.deepStrictEqual(scanText("post('/api/observability/v1/traces')"), []);
  assert.deepStrictEqual(
    scanText("post('https://otel.example/v1/traces')").map((finding) => finding.pattern),
    ["/v1/traces"],
  );
});

it("escapes newlines in the context", () => {
  const [finding] = scanText("line one\nposthog\nline three");
  assert.strictEqual(finding!.context, "line one\\nposthog\\nline three");
});

it.effect("finds a denied string in a tarball inside an asar inside an .app", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "fork-scan-test-" });

    const serverDir = path.join(root, "server");
    yield* fs.makeDirectory(serverDir);
    yield* fs.writeFileString(
      path.join(serverDir, "server.js"),
      "fetch('https://ingest.t3.codes/e')",
    );
    const asarSource = path.join(root, "asar-source");
    yield* fs.makeDirectory(asarSource);
    const tar = yield* spawner.spawn(
      ChildProcess.make(
        "tar",
        ["-czf", path.join(asarSource, "inner.tar.gz"), "-C", serverDir, "."],
        {
          stdin: "ignore",
          stdout: "ignore",
          stderr: "pipe",
        },
      ),
    );
    assert.strictEqual(Number(yield* tar.exitCode), 0);

    const app = path.join(root, "Demo.app");
    yield* fs.makeDirectory(path.join(app, "Contents/Resources"), { recursive: true });
    yield* fs.makeDirectory(path.join(app, "Contents/MacOS"), { recursive: true });
    yield* fs.writeFileString(path.join(app, "Contents/MacOS/Demo"), "posthog");
    yield* Effect.promise(() =>
      createPackage(asarSource, path.join(app, "Contents/Resources/app.asar")),
    );

    const findings = yield* scanArtifact(app);
    assert.deepStrictEqual(
      findings.map(({ artifact, file, pattern }) => ({ artifact, file, pattern })),
      [{ artifact: app, file: "app.asar!/inner.tar.gz!/server.js", pattern: "t3.codes" }],
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("a clean directory has no findings", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "fork-scan-test-" });
    yield* fs.makeDirectory(path.join(root, "nested"));
    yield* fs.writeFileString(path.join(root, "nested/index.js"), "console.log('hello')");
    yield* fs.symlink("/etc/hosts", path.join(root, "link"));
    assert.deepStrictEqual(yield* scanArtifact(root), []);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("skips source maps", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "fork-scan-test-" });
    yield* fs.writeFileString(path.join(root, "index.js.map"), "https://ingest.t3.codes/e");
    assert.deepStrictEqual(yield* scanArtifact(root), []);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
