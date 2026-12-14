#!/usr/bin/env node
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Command } from "effect/cli";

import { DENIED_PACKAGES } from "./fork-privacy-policy.ts";

export class DeniedDependenciesError extends Schema.TaggedError<DeniedDependenciesError>()(
  "DeniedDependenciesError",
  {
    hits: Schema.Array(Schema.Struct({ name: Schema.String, pattern: Schema.String })),
  },
) {
  override get message(): string {
    return `pnpm-lock.yaml contains denied packages: ${this.hits
      .map((hit) => `${hit.name} (matches ${hit.pattern})`)
      .join(", ")}.`;
  }
}

const globToRegExp = (pattern: string) =>
  new RegExp(
    `^${pattern
      .split("*")
      .map((part) => part.replace(/[.+?^${}()|[\]\\/]/g, "\\$&"))
      .join(".*")}$`,
  );

const DENIED = DENIED_PACKAGES.map((pattern) => ({ pattern, regexp: globToRegExp(pattern) }));

const packageNameOfKey = (key: string) => {
  const unquoted = key.replace(/^(['"])(.*)\1$/, "$2");
  const versionAt = unquoted.indexOf("@", 1);
  return versionAt === -1 ? unquoted : unquoted.slice(0, versionAt);
};

export function findDeniedPackages(
  lockfile: string,
): ReadonlyArray<{ readonly name: string; readonly pattern: string }> {
  const hits = new Map<string, string>();
  let inSection = false;
  for (const line of lockfile.split("\n")) {
    if (/^\S/.test(line)) {
      inSection = /^(packages|snapshots):\s*$/.test(line);
      continue;
    }
    const key = inSection ? /^ {2}(\S.*):(?:\s.*)?$/.exec(line)?.[1] : undefined;
    if (key === undefined) continue;
    const name = packageNameOfKey(key);
    const denied = DENIED.find(({ regexp }) => regexp.test(name));
    if (denied) hits.set(name, denied.pattern);
  }
  return [...hits]
    .map(([name, pattern]) => ({ name, pattern }))
    .toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export const checkDeps = Effect.fn("forkCheckDeps")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const lockfile = yield* fs.readFileString(
    yield* path.fromFileUrl(new URL("../pnpm-lock.yaml", import.meta.url)),
  );
  const hits = findDeniedPackages(lockfile);
  if (hits.length > 0) {
    return yield* new DeniedDependenciesError({ hits });
  }
  yield* Console.log("fork-check-deps: OK, no denied packages in pnpm-lock.yaml");
});

const command = Command.make("fork-check-deps", {}, checkDeps).pipe(
  Command.withDescription(
    "Fail when pnpm-lock.yaml contains a denied telemetry or update package.",
  ),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
