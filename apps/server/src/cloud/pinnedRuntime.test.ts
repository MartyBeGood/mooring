import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import {
  ensurePinnedRuntimeInstalled,
  pinnedRuntimeCommand,
  PinnedRuntimeInstallError,
  pointServicePathAtRuntime,
} from "./pinnedRuntime.ts";
import { SERVICE_LAUNCHER_CONTEXT_ENV } from "./serviceProtocol.ts";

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

it.layer(NodeServices.layer)("pointServicePathAtRuntime", (it) => {
  it.effect.skipIf(HostProcess.Platform.defaultValue() === "win32")(
    "points only a service child's PATH at its own runtime",
    () =>
      Effect.gen(function* () {
        const installedPath = "/home/user/.t3/runtime/versions/1.0.0:/usr/bin:/bin";
        const service = { PATH: installedPath, [SERVICE_LAUNCHER_CONTEXT_ENV]: "{}" };
        const foreground = { PATH: installedPath };
        for (const environment of [service, foreground]) {
          yield* pointServicePathAtRuntime("/home/user/.t3", "1.1.0").pipe(
            Effect.provideService(HostProcess.Platform, "darwin"),
            Effect.provideService(HostProcess.Environment, environment),
          );
        }
        assert.equal(service.PATH, "/home/user/.t3/runtime/versions/1.1.0:/usr/bin:/bin");
        assert.equal(foreground.PATH, installedPath);
      }),
  );
});
