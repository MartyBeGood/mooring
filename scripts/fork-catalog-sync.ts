#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A one-shot port tool; synchronous Node APIs keep it small.
// Brings the committed GT catalogs in line with the source without reordering them: `gt generate` writes its own order, so its output is never committed.
// Usage: node scripts/fork-catalog-sync.ts [--from <ref>] [--add]   (--from takes missing entries from the catalogs of a commit, --add adds the rest in English)
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import * as NodeUtil from "node:util";

export const CATALOG_APPS = ["apps/web", "apps/desktop"] as const;
const ROOT = NodePath.resolve(import.meta.dirname, "..");

/** The raw text of every top-level entry, so entries that stay keep their exact bytes. */
export function catalogEntries(catalog: string): Map<string, string> {
  const entries = new Map<string, string>();
  let key: string | undefined;
  for (const line of catalog.split("\n").slice(1)) {
    if (line === "}") break;
    const started = /^ {2}"([^"]+)":/.exec(line)?.[1];
    if (started === undefined && key === undefined) throw new Error(`Unexpected line: ${line}`);
    entries.set((key = started ?? key!), started ? line : `${entries.get(key!)}\n${line}`);
  }
  return new Map([...entries].map(([name, text]) => [name, text.replace(/,$/, "")]));
}

export const joinCatalog = (entries: ReadonlyMap<string, string>) =>
  `{\n${[...entries.values()].join(",\n")}\n}\n`;

/**
 * Drops the keys `generatedKeys` lacks and inserts those of `add`, each after its nearest preceding neighbour in generated order.
 */
export function syncCatalog(
  committed: string,
  generatedKeys: ReadonlyArray<string>,
  add: ReadonlyMap<string, unknown>,
): string {
  const generated = new Set(generatedKeys);
  const kept = [...catalogEntries(committed)].filter(([key]) => generated.has(key));
  const present = new Set(kept.map(([key]) => key));
  let previous: string | undefined;
  for (const key of generatedKeys) {
    if (!present.has(key)) {
      if (!add.has(key)) continue;
      const at = kept.findIndex(([name]) => name === previous) + 1;
      kept.splice(at, 0, [key, `  "${key}": ${JSON.stringify(add.get(key))}`]);
      present.add(key);
    }
    previous = key;
  }
  return joinCatalog(new Map(kept));
}

/** The English catalog `gt generate` would write for an app. It is written to a temporary directory, so the checkout never changes. */
export function generateEnglish(app: string, root = ROOT): Record<string, unknown> {
  const cwd = NodePath.join(root, app);
  const temp = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "fork-gt-"));
  try {
    const config = JSON.parse(NodeFS.readFileSync(NodePath.join(cwd, "gt.config.json"), "utf8"));
    config.files.gt.output = NodePath.join(temp, "[locale].json");
    const configPath = NodePath.join(temp, "gt.config.json");
    NodeFS.writeFileSync(configPath, JSON.stringify(config));
    const gt = NodeChildProcess.spawnSync(
      process.execPath,
      ["node_modules/gt/bin/main.js", "generate", "-c", configPath, "--omit-config-ids"],
      { cwd, encoding: "utf8" },
    );
    if (gt.status !== 0) {
      throw new Error(
        `${app}: gt generate failed\n${gt.error?.message ?? ""}${gt.stdout}${gt.stderr}`,
      );
    }
    return JSON.parse(NodeFS.readFileSync(NodePath.join(temp, "en.json"), "utf8"));
  } finally {
    NodeFS.rmSync(temp, { recursive: true, force: true });
  }
}

/** Runs this checkout's Vite+, also when PATH names another checkout's. */
export const runVitePlus = (args: ReadonlyArray<string>, cwd: string) =>
  NodeChildProcess.spawnSync(
    process.execPath,
    [NodeURL.fileURLToPath(import.meta.resolve("vite-plus/bin")), ...args],
    { cwd, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } },
  );

export function formatFiles(files: ReadonlyArray<string>, root = ROOT): void {
  if (files.length === 0) return;
  const fmt = runVitePlus(["fmt", ...files], root);
  if (fmt.status !== 0) {
    throw new Error(`vp fmt failed\n${fmt.error?.message ?? ""}${fmt.stdout}${fmt.stderr}`);
  }
}

export function catalogFiles(app: string, root = ROOT): ReadonlyArray<string> {
  const directory = NodePath.join(root, app, "src/i18n/translations");
  return NodeFS.readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .toSorted()
    .map((name) => NodePath.join(directory, name));
}

/** The catalog a git ref has for a file, or an empty one when the file is not there. */
function catalogAt(ref: string, file: string, root: string): Record<string, unknown> {
  const git = (...args: ReadonlyArray<string>) =>
    NodeChildProcess.execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
  const path = NodePath.relative(root, file).split(NodePath.sep).join("/");
  if (git("ls-tree", "--name-only", "--full-tree", ref, "--", path) === "") return {};
  return JSON.parse(git("show", `${ref}:${path}`));
}

export function syncApp(
  app: string,
  english: Record<string, unknown>,
  options: { readonly add: boolean; readonly from?: string | undefined; readonly root?: string },
): { readonly missing: ReadonlyMap<string, unknown>; readonly changed: ReadonlyArray<string> } {
  const root = options.root ?? ROOT;
  const missing = new Map<string, unknown>();
  const synced = catalogFiles(app, root).map((file) => {
    const committed = NodeFS.readFileSync(file, "utf8");
    const entries = catalogEntries(committed);
    const other = options.from === undefined ? {} : catalogAt(options.from, file, root);
    const add = new Map<string, unknown>();
    for (const [key, value] of Object.entries(english)) {
      if (entries.has(key)) continue;
      if (key in other) add.set(key, other[key]);
      else {
        missing.set(key, value);
        if (options.add) add.set(key, value);
      }
    }
    return { file, committed, text: syncCatalog(committed, Object.keys(english), add) };
  });
  const changed = synced.filter(({ committed, text }) => text !== committed);
  for (const { file, text } of changed) NodeFS.writeFileSync(file, text);
  return { missing, changed: changed.map(({ file }) => file) };
}

if (import.meta.main) {
  const { values } = NodeUtil.parseArgs({
    options: { add: { type: "boolean", default: false }, from: { type: "string" } },
  });
  // Both apps are generated before a catalog is written, so a failure leaves the checkout as it was.
  const generated = CATALOG_APPS.map((app) => ({ app, english: generateEnglish(app) }));
  for (const { app, english } of generated) {
    const { missing, changed } = syncApp(app, english, values);
    formatFiles(changed);
    console.log(`${app}: ${changed.length} catalogs changed, ${missing.size} keys missing`);
    for (const [key, value] of missing) {
      console.log(
        `  ${values.add ? "added in English" : "missing"} ${key} ${JSON.stringify(value)}`,
      );
    }
    if (missing.size > 0 && !values.add) process.exitCode = 1;
  }
}
