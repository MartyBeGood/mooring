import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import {
  ensurePinnedRuntimeInstalled,
  pinnedRuntimeCommand,
  PinnedRuntimeInstallError,
} from "./pinnedRuntime.ts";

const version = "1.2.3";
it.layer(NodeServices.layer)("ensurePinnedRuntimeInstalled", (it) => {
  it.effect("refuses to install a version that is not present", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-pinned-missing-" });
      const exit = yield* Effect.exit(
        ensurePinnedRuntimeInstalled({
          baseDir,
          version,
          fs,
          path,
          platform: "linux",
          validate: () => Effect.die("nothing to validate"),
        }),
      );
      assert.isTrue(Exit.isFailure(exit));
      const error = Exit.isFailure(exit) ? Exit.findErrorOption(exit) : undefined;
      assert.isTrue(error?._tag === "Some");
      if (error?._tag !== "Some") return;
      assert.instanceOf(error.value, PinnedRuntimeInstallError);
      assert.equal(
        (error.value as PinnedRuntimeInstallError).step,
        `finding the installed runtime ${version} (Mooring does not download servers)`,
      );
    }),
  );

  it.effect("returns the installed runtime", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-pinned-installed-" });
      const versionDir = path.join(baseDir, "runtime", "versions", version);
      yield* fs.makeDirectory(versionDir, { recursive: true });
      yield* fs.writeFileString(path.join(versionDir, "t3"), "#!/bin/sh\n");
      yield* fs.writeFileString(path.join(versionDir, ".install-complete"), `${version}\n`);
      let validations = 0;
      const paths = yield* ensurePinnedRuntimeInstalled({
        baseDir,
        version,
        fs,
        path,
        platform: "linux",
        validate: () =>
          Effect.sync(() => {
            validations += 1;
          }),
      });
      assert.equal(paths.entryPath, path.join(versionDir, "t3"));
      assert.deepEqual(pinnedRuntimeCommand(paths), { command: paths.entryPath, args: [] });
      assert.equal(validations, 1);
    }),
  );
});
