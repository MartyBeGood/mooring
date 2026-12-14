import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { findDeniedPackages } from "./fork-check-deps.ts";

const LOCKFILE = `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      '@clerk/clerk-js':
        specifier: ^5.1.0
        version: 5.1.0

packages:

  '@clerk/clerk-js@5.1.0':
    resolution: {integrity: sha512-x}

  posthog-node@4.0.0:
    resolution: {integrity: sha512-x}

  '@opentelemetry/exporter-trace-otlp-http@0.57.0':
    resolution: {integrity: sha512-x}

  '@opentelemetry/api@1.9.0':
    resolution: {integrity: sha512-x}

  effect@4.0.0:
    resolution: {integrity: sha512-x}

  segment-tree@1.0.0:
    resolution: {integrity: sha512-x}

snapshots:

  '@clerk/clerk-js@5.1.0(react@19.0.0)':
    dependencies:
      effect: 4.0.0

  posthog-node@4.0.0:
    dependencies:
      effect: 4.0.0

  effect@4.0.0: {}
`;

it("finds denied packages in the packages section", () => {
  assert.deepStrictEqual(findDeniedPackages(LOCKFILE), [
    { name: "@clerk/clerk-js", pattern: "@clerk/*" },
    { name: "@opentelemetry/exporter-trace-otlp-http", pattern: "@opentelemetry/exporter-*" },
    { name: "posthog-node", pattern: "posthog*" },
  ]);
});

it.effect("the repository lockfile has no denied packages", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const lockfile = yield* fs.readFileString(
      yield* path.fromFileUrl(new URL("../pnpm-lock.yaml", import.meta.url)),
    );
    assert.deepStrictEqual(findDeniedPackages(lockfile), []);
  }).pipe(Effect.provide(NodeServices.layer)),
);
