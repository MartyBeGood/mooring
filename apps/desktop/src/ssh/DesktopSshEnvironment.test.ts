import { assert, describe, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import * as DesktopSshEnvironment from "./DesktopSshEnvironment.ts";

const X64_SHA = "a".repeat(64);
const ARM64_SHA = "b".repeat(64);

const writeChecksums = Effect.fn("writeChecksums")(function* (contents: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const resourcesPath = yield* fileSystem.makeTempDirectoryScoped({
    prefix: "mooring-server-archives-",
  });
  const directory = path.join(resourcesPath, "server-archives");
  yield* fileSystem.makeDirectory(directory, { recursive: true });
  yield* fileSystem.writeFileString(path.join(directory, "SHA256SUMS"), contents);
  return { resourcesPath, directory };
});

describe("readBundledServerArchives", () => {
  it.effect("reads this version's bundled archive checksums", () =>
    Effect.gen(function* () {
      const { resourcesPath, directory } = yield* writeChecksums(
        [
          `${X64_SHA}  mooring-0.1.14-linux-x64.tar.gz`,
          `${ARM64_SHA}  mooring-0.1.14-linux-arm64.tar.gz`,
          `${"c".repeat(64)}  mooring-0.1.13-linux-x64.tar.gz`,
          "",
        ].join("\n"),
      );
      const bundle = yield* DesktopSshEnvironment.readBundledServerArchives(
        resourcesPath,
        "0.1.14",
      );
      assert.strictEqual(bundle?.directory, directory);
      assert.strictEqual(bundle?.checksums.size, 2);
      assert.strictEqual(bundle?.checksums.get("linux-x64"), X64_SHA);
      assert.strictEqual(bundle?.checksums.get("linux-arm64"), ARM64_SHA);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("has no bundle when SHA256SUMS is missing", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const resourcesPath = yield* fileSystem.makeTempDirectoryScoped({
        prefix: "mooring-server-archives-",
      });
      const bundle = yield* DesktopSshEnvironment.readBundledServerArchives(
        resourcesPath,
        "0.1.14",
      );
      assert.strictEqual(bundle, null);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("has no bundle when SHA256SUMS lists another version only", () =>
    Effect.gen(function* () {
      const { resourcesPath } = yield* writeChecksums(
        `${"c".repeat(64)}  mooring-0.1.13-linux-x64.tar.gz\n`,
      );
      const bundle = yield* DesktopSshEnvironment.readBundledServerArchives(
        resourcesPath,
        "0.1.14",
      );
      assert.strictEqual(bundle, null);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
