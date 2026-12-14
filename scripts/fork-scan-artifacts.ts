#!/usr/bin/env node
import { extractAll } from "@electron/asar";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type { PlatformError } from "effect/PlatformError";
import * as Schema from "effect/Schema";
import { Argument, Command } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { ARTIFACT_EXCEPTIONS, DENIED_ARTIFACT_PATTERNS } from "./fork-privacy-policy.ts";

const CONTEXT_CHARS = 60;

type ScanServices = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

export interface Finding {
  readonly artifact: string;
  readonly file: string;
  readonly pattern: string;
  readonly context: string;
}

export class ScanError extends Schema.TaggedError<ScanError>()("ScanError", {
  path: Schema.String,
  detail: Schema.String,
}) {
  override get message(): string {
    return `Could not scan ${this.path}: ${this.detail}`;
  }
}

export class DeniedArtifactStringsError extends Schema.TaggedError<DeniedArtifactStringsError>()(
  "DeniedArtifactStringsError",
  { count: Schema.Number },
) {
  override get message(): string {
    return `Built artifacts contain ${this.count} denied string(s); see the findings above.`;
  }
}

const occurrences = (haystack: string, needle: string) => {
  const starts: Array<number> = [];
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    starts.push(at);
  }
  return starts;
};

export function scanText(
  text: string,
  lists: {
    readonly patterns: ReadonlyArray<string>;
    readonly exceptions: ReadonlyArray<{ readonly text: string }>;
  } = { patterns: DENIED_ARTIFACT_PATTERNS, exceptions: ARTIFACT_EXCEPTIONS },
): ReadonlyArray<{ readonly pattern: string; readonly context: string }> {
  const lower = text.toLowerCase();
  const excepted = lists.exceptions.flatMap((exception) => {
    const needle = exception.text.toLowerCase();
    return occurrences(lower, needle).map((start) => ({ start, end: start + needle.length }));
  });
  return lists.patterns.flatMap((pattern) => {
    const needle = pattern.toLowerCase();
    return occurrences(lower, needle)
      .filter(
        (start) =>
          !excepted.some((span) => span.start <= start && start + needle.length <= span.end),
      )
      .map((start) => ({
        pattern,
        context: text
          .slice(Math.max(0, start - CONTEXT_CHARS), start + needle.length + CONTEXT_CHARS)
          .replaceAll("\r", "\\r")
          .replaceAll("\n", "\\n"),
      }));
  });
}

const isTarball = (name: string) => name.endsWith(".tar.gz") || name.endsWith(".tgz");

const extractTarball = Effect.fn("extractTarball")(function* (archive: string, dest: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(
    ChildProcess.make("tar", ["-xzf", archive, "-C", dest], {
      stdin: "ignore",
      stdout: "ignore",
      stderr: "inherit",
    }),
  );
  const exitCode = Number(yield* child.exitCode);
  if (exitCode !== 0) {
    return yield* new ScanError({ path: archive, detail: `tar exited with ${exitCode}` });
  }
});

const scanFile = Effect.fn("scanFile")(function* (
  artifact: string,
  absolute: string,
  label: string,
): Effect.fn.Return<ReadonlyArray<Finding>, ScanError | PlatformError, ScanServices> {
  const fs = yield* FileSystem.FileSystem;
  const name = absolute.toLowerCase();
  if (name.endsWith(".asar") || isTarball(name)) {
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const dest = yield* fs.makeTempDirectoryScoped({ prefix: "fork-scan-" });
        if (isTarball(name)) {
          yield* extractTarball(absolute, dest);
        } else {
          yield* Effect.try({
            try: () => extractAll(absolute, dest),
            catch: (cause) => new ScanError({ path: absolute, detail: String(cause) }),
          });
        }
        return yield* scanTree(artifact, dest, `${label}!/`);
      }),
    );
  }
  const text = new TextDecoder("latin1").decode(yield* fs.readFile(absolute));
  return scanText(text).map((hit) => ({ artifact, file: label, ...hit }));
});

const scanTree = Effect.fn("scanTree")(function* (
  artifact: string,
  directory: string,
  prefix: string,
): Effect.fn.Return<ReadonlyArray<Finding>, ScanError | PlatformError, ScanServices> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const entries = (yield* fs.readDirectoryEntries(directory)).toSorted((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  const findings: Array<Finding> = [];
  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    if (entry.type === "Directory") {
      findings.push(...(yield* scanTree(artifact, absolute, `${prefix}${entry.name}/`)));
    } else if (entry.type === "File" && !entry.name.endsWith(".map")) {
      findings.push(...(yield* scanFile(artifact, absolute, `${prefix}${entry.name}`)));
    }
  }
  return findings;
});

export const scanArtifact = Effect.fn("scanArtifact")(
  function* (artifact: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const info = yield* fs.stat(artifact);
    if (info.type !== "Directory") {
      return yield* scanFile(artifact, artifact, path.basename(artifact));
    }
    const root = artifact.replace(/\/+$/, "").endsWith(".app")
      ? path.join(artifact, "Contents/Resources")
      : artifact;
    return yield* scanTree(artifact, root, "");
  },
  (effect, artifact) =>
    Effect.mapError(effect, (cause) =>
      cause._tag === "ScanError" ? cause : new ScanError({ path: artifact, detail: cause.message }),
    ),
);

export const scanArtifacts = Effect.fn("forkScanArtifacts")(function* (
  artifacts: ReadonlyArray<string>,
) {
  const findings: Array<Finding> = [];
  for (const artifact of artifacts) {
    findings.push(...(yield* scanArtifact(artifact)));
  }
  for (const finding of findings) {
    yield* Console.log(
      `${finding.artifact}: ${finding.file}: ${finding.pattern}: ${finding.context}`,
    );
  }
  if (findings.length > 0) {
    return yield* new DeniedArtifactStringsError({ count: findings.length });
  }
  yield* Console.log(
    `fork-scan-artifacts: OK, no denied strings in ${artifacts.length} artifact(s)`,
  );
});

const command = Command.make(
  "fork-scan-artifacts",
  {
    artifacts: Argument.Path("artifact", { mustExist: true }).pipe(
      Argument.withDescription("A .app, directory, .asar or .tar.gz to scan."),
      Argument.atLeast(1),
    ),
  },
  ({ artifacts }) => scanArtifacts(artifacts),
).pipe(Command.withDescription("Fail when a built artifact contains a denied telemetry string."));

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
