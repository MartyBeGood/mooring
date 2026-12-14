import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";

import * as HostProcess from "@t3tools/shared/HostProcess";

import { SERVICE_LAUNCHER_CONTEXT_ENV } from "./serviceProtocol.ts";

const PINNED_RUNTIME_DIR = "runtime";

export interface PinnedRuntimePaths {
  readonly versionDir: string;
  readonly entryPath: string;
  readonly sentinelPath: string;
}

export function pinnedRuntimeCommand(paths: PinnedRuntimePaths): {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
} {
  return { command: paths.entryPath, args: [] };
}

export function pinnedRuntimeVersionsDir(path: Path.Path, baseDir: string): string {
  return path.join(baseDir, PINNED_RUNTIME_DIR, "versions");
}

/** The command name `mooring install` writes and launcher discovery looks for (`.cmd` on Windows). */
export const CLI_COMMAND_NAME = "mooring";

export function pinnedRuntimePaths(
  path: Path.Path,
  baseDir: string,
  version: string,
  platform: NodeJS.Platform,
): PinnedRuntimePaths {
  const versionDir = path.join(pinnedRuntimeVersionsDir(path, baseDir), version);
  return {
    versionDir,
    entryPath: path.join(versionDir, platform === "win32" ? "t3.exe" : "t3"),
    sentinelPath: path.join(versionDir, ".install-complete"),
  };
}

export class PinnedRuntimeInstallError extends Schema.TaggedError<PinnedRuntimeInstallError>()(
  "PinnedRuntimeInstallError",
  {
    step: Schema.String,
    exitCode: Schema.optional(Schema.Number),
    stdoutLength: Schema.optional(Schema.Number),
    stderrLength: Schema.optional(Schema.Number),
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.exitCode === undefined
      ? `Pinned runtime install failed while ${this.step}.`
      : `Pinned runtime install failed while ${this.step} (exit code ${this.exitCode}).`;
  }
}

export class PinnedRuntimePreflightBlockedError extends Schema.TaggedError<PinnedRuntimePreflightBlockedError>()(
  "PinnedRuntimePreflightBlockedError",
  {
    version: Schema.String,
    reason: Schema.String,
  },
) {
  override get message(): string {
    return this.reason;
  }
}

interface PinnedRuntimeInstallInput {
  readonly baseDir: string;
  readonly version: string;
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly validate: (
    paths: PinnedRuntimePaths,
  ) => Effect.Effect<void, PinnedRuntimeInstallError | PinnedRuntimePreflightBlockedError>;
  readonly platform: NodeJS.Platform;
}

export const ensurePinnedRuntimeInstalled = Effect.fn("cloud.pinned_runtime.ensure_installed")(
  function* (input: PinnedRuntimeInstallInput) {
    const { fs } = input;
    const paths = pinnedRuntimePaths(input.path, input.baseDir, input.version, input.platform);
    const [entryExists, sentinel] = yield* Effect.all([
      fs.exists(paths.entryPath),
      fs.readFileString(paths.sentinelPath).pipe(Effect.option),
    ]).pipe(
      Effect.mapError(
        (cause) => new PinnedRuntimeInstallError({ step: "checking the pinned runtime", cause }),
      ),
    );
    if (!entryExists || Option.isNone(sentinel) || sentinel.value.trim() !== input.version) {
      return yield* new PinnedRuntimeInstallError({
        step: `finding the installed runtime ${input.version} (Mooring does not download servers)`,
      });
    }
    yield* input.validate(paths);
    return paths;
  },
);

/**
 * One `t3` launcher path per line, appended by the install scripts and by any prune that finds a
 * launcher on PATH. A service does not see the installer's `T3CODE_INSTALL_BIN_DIR` or the
 * interactive PATH, so this is how it finds a custom one, including installs that predate the file.
 */
const PINNED_RUNTIME_LAUNCHERS_FILE = "launchers";

/**
 * Starts on a fresh line whatever the file ends with when the append lands: another process's
 * append may have been cut short since this one read the file. Readers skip the blank lines.
 */
const launcherRecords = (launchers: ReadonlyArray<string>) =>
  `\n${launchers.map((launcher) => `${launcher}\n`).join("")}`;

export function launcherOwnsVersionsDir(
  path: Path.Path,
  versionsDir: string,
  candidate: string,
): boolean {
  const relative = path.relative(versionsDir, path.resolve(candidate));
  return relative.length > 0 && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/**
 * A launch agent's PATH names the runtime it was installed with, and a launcher started before an
 * update keeps passing that on. Point it at this runtime so agent shells run this `t3`.
 */
export const pointServicePathAtRuntime = Effect.fn("pinnedRuntime.pointServicePathAtRuntime")(
  function* (baseDir: string, version: string) {
    const path = yield* Path.Path;
    const platform = yield* HostProcess.Platform;
    const environment = yield* HostProcess.Environment;
    const servicePath = environment.PATH;
    if (environment[SERVICE_LAUNCHER_CONTEXT_ENV] === undefined || servicePath === undefined)
      return;
    const versionsDir = pinnedRuntimeVersionsDir(path, baseDir);
    const { versionDir } = pinnedRuntimePaths(path, baseDir, version, platform);
    const delimiter = platform === "win32" ? ";" : ":";
    environment.PATH = servicePath
      .split(delimiter)
      .map((directory) =>
        directory !== "" && launcherOwnsVersionsDir(path, versionsDir, directory)
          ? versionDir
          : directory,
      )
      .join(delimiter);
  },
);

/** Node preserves argv0's spelling; resolve bare names on PATH to find the launcher symlink. */
export const resolveLauncherPath = Effect.gen(function* () {
  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;
  const invokedAs = yield* HostProcess.InvokedAs;
  const cwd = yield* HostProcess.WorkingDirectory;
  const environment = yield* HostProcess.Environment;
  const platform = yield* HostProcess.Platform;
  if (invokedAs.includes("/") || invokedAs.includes("\\")) {
    return path.resolve(cwd, invokedAs);
  }
  const delimiter = platform === "win32" ? ";" : ":";
  const searchPath = environment["PATH"] ?? "";
  for (const directory of searchPath.split(delimiter)) {
    // POSIX shells search the working directory for an empty entry of a nonempty PATH.
    if (directory.length === 0 && (platform === "win32" || searchPath.length === 0)) continue;
    const candidate = path.resolve(cwd, directory || ".", invokedAs);
    const info = yield* fs.stat(candidate).pipe(Effect.option);
    // Like the shell, pass over directories and non-executable files named the same.
    if (
      Option.isSome(info) &&
      info.value.type === "File" &&
      (platform === "win32" || (info.value.mode & 0o111) !== 0)
    ) {
      return candidate;
    }
  }
  return undefined;
});

/**
 * `t3 update` repoints the launcher it was started through, which may be on neither PATH nor the
 * default bin dir. Unrecorded, the next prune would remove the runtime it now points at.
 */
export const recordPinnedRuntimeLauncher = Effect.fn("cloud.pinned_runtime.record_launcher")(
  function* (input: { readonly baseDir: string; readonly launcher: string }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const launchersFile = path.join(
      input.baseDir,
      PINNED_RUNTIME_DIR,
      PINNED_RUNTIME_LAUNCHERS_FILE,
    );
    // Prune may run in another process, such as the service, whose working directory differs.
    const launcher = path.resolve(input.launcher);
    const recorded = yield* fs.readFileString(launchersFile).pipe(Effect.orElseSucceed(() => ""));
    if (recorded.split(/\r?\n/).includes(launcher)) return;
    yield* fs.writeFileString(launchersFile, launcherRecords([launcher]), { flag: "a" });
  },
);

/** Whether `candidate` is a version's own executable, `<versionsDir>/<version>/{mooring,t3}[.exe]`. */
export function isVersionExecutable(
  path: Path.Path,
  versionsDir: string,
  candidate: string,
): boolean {
  const relative = path.relative(versionsDir, path.resolve(candidate));
  // On another Windows drive, relative() returns the absolute path, like `D:\t3.exe`.
  return (
    !path.isAbsolute(relative) && /^(?!\.\.)[^\\/]+[\\/](?:mooring|t3)(?:\.exe)?$/i.test(relative)
  );
}

/** The executable a `t3.cmd` shim written by the install script or `t3 update` runs. */
export const windowsShimTarget = (contents: string) => /^"([^"]+)"/m.exec(contents)?.[1];

/** Like {@link windowsShimTarget}, but only for a shim exactly as written; never a user's wrapper. */
export const generatedWindowsShimTarget = (contents: string) =>
  /^@echo off\r?\n"([^"]+)" %\*\s*$/.exec(contents)?.[1];

/**
 * The `t3` script the install scripts and `t3 update` write on macOS and Linux. Exec by absolute
 * path: through a symlink, argv0 is the link, and the Cursor SDK looks for its helpers beside it.
 */
export const posixLauncherScript = (executable: string) =>
  `#!/bin/sh\nexec '${executable.replaceAll("'", "'\\''")}' "$@"\n`;

/** The executable a script exactly as {@link posixLauncherScript} writes it runs; never a user's wrapper. */
export const readPosixLauncherTarget = Effect.fn("cloud.pinned_runtime.read_posix_launcher")(
  function* (launcher: string) {
    const fs = yield* FileSystem.FileSystem;
    // Stat first so a runtime binary found the same way is never read whole.
    const info = yield* fs.stat(launcher).pipe(Effect.option);
    if (Option.isNone(info) || info.value.type !== "File" || info.value.size > 4096n) {
      return undefined;
    }
    const contents = yield* fs.readFileString(launcher).pipe(Effect.option);
    if (Option.isNone(contents)) return undefined;
    const quoted = /^#!\/bin\/sh\nexec '((?:[^']|'\\'')*)' "\$@"\n$/.exec(contents.value)?.[1];
    return quoted?.replaceAll("'\\''", "'");
  },
);

/**
 * The `t3` launchers that may have started this executable on macOS or Linux: the legacy symlink
 * into this home's runtime/versions it was run through, if any, then, since a script execs the
 * executable and argv0 names it, every unedited {@link posixLauncherScript} that runs it, PATH first.
 */
const findPosixLaunchers = Effect.fn("cloud.pinned_runtime.find_posix_launchers")(
  function* (input: { readonly launchedAs: string; readonly versionsDir: string }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const environment = yield* HostProcess.Environment;
    const launchers: Array<string> = [];
    const realPath = (file: string) =>
      fs.realPath(file).pipe(Effect.orElseSucceed(() => undefined));
    const realVersionsDir = yield* realPath(input.versionsDir);
    const linkTarget = yield* fs.readLink(input.launchedAs).pipe(Effect.option);
    if (Option.isSome(linkTarget)) {
      const resolved = path.resolve(path.dirname(input.launchedAs), linkTarget.value);
      // The link and the T3 home may name the same directory through different symlinks.
      const realDir = yield* realPath(path.dirname(resolved));
      const intoVersionsDir =
        isVersionExecutable(path, input.versionsDir, resolved) ||
        (realDir !== undefined &&
          realVersionsDir !== undefined &&
          isVersionExecutable(path, realVersionsDir, path.join(realDir, path.basename(resolved))));
      if (!intoVersionsDir) return launchers;
      launchers.push(input.launchedAs);
    }
    const executable = yield* realPath(input.launchedAs);
    if (
      executable === undefined ||
      realVersionsDir === undefined ||
      !isVersionExecutable(path, realVersionsDir, executable)
    ) {
      return launchers;
    }
    const recorded = yield* fs
      .readFileString(path.join(path.dirname(input.versionsDir), "launchers"))
      .pipe(Effect.orElseSucceed(() => ""));
    const cwd = yield* HostProcess.WorkingDirectory;
    const searchPath = environment["PATH"] ?? "";
    const candidates = [
      // PATH first, resolved like the shell does: it decides which t3 the user runs. An empty
      // entry of a nonempty PATH is the working directory; an empty PATH searches nothing.
      ...(searchPath.length === 0 ? [] : searchPath.split(":")).map((directory) =>
        path.resolve(cwd, directory || ".", CLI_COMMAND_NAME),
      ),
      path.join(
        environment["T3CODE_INSTALL_BIN_DIR"] ||
          path.join(yield* HostProcess.HomeDirectory, ".local", "bin"),
        CLI_COMMAND_NAME,
      ),
      ...recorded.split(/\r?\n/),
    ].filter((candidate) => path.isAbsolute(candidate));
    for (const candidate of candidates) {
      // The script itself, so an alias that links to it keeps working.
      const script = yield* realPath(candidate);
      if (script === undefined || launchers.includes(script)) continue;
      // Like the shell, pass over a script nobody can execute.
      const info = yield* fs.stat(script).pipe(Effect.option);
      if (Option.isNone(info) || (info.value.mode & 0o111) === 0) continue;
      const target = yield* readPosixLauncherTarget(script);
      if (target !== undefined && (yield* realPath(target)) === executable) launchers.push(script);
    }
    return launchers;
  },
);

/** The first of {@link findPosixLaunchers}: the launcher a user most likely ran. */
export const findPosixLauncher = (input: {
  readonly launchedAs: string;
  readonly versionsDir: string;
}) => findPosixLaunchers(input).pipe(Effect.map((launchers) => launchers[0]));

/** Writes {@link posixLauncherScript} at `launcher` in one rename, replacing a legacy symlink rather than writing through it. */
export const writePosixLauncher = Effect.fn("cloud.pinned_runtime.write_posix_launcher")(
  function* (input: {
    readonly launcher: string;
    readonly executable: string;
    /** Fail instead of replacing a file that is there, even one created after the caller looked. */
    readonly exclusive: boolean;
  }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const staging = yield* fs.makeTempFileScoped({
      directory: path.dirname(input.launcher),
      prefix: ".t3-",
    });
    yield* fs.writeFileString(staging, posixLauncherScript(input.executable));
    yield* fs.chmod(staging, 0o755);
    yield* input.exclusive ? fs.link(staging, input.launcher) : fs.rename(staging, input.launcher);
  },
  Effect.scoped,
);
