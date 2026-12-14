#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A one-shot port tool; synchronous Node APIs keep it small.
// Renames upstream's display text to Mooring: the content of `fork: apply display branding (generated)`. See docs/fork/branding.md.
// Usage: node scripts/fork-brand.ts [--check]   (--check writes nothing and only runs the audit)
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

import { pairKeys, rekeyCatalog } from "./fork-brand-catalogs.ts";
import { brandText, leftoverBrands, textSpans } from "./fork-brand-rules.ts";
import {
  CATALOG_APPS,
  catalogFiles,
  formatFiles,
  generateEnglish,
  runVitePlus,
} from "./fork-catalog-sync.ts";

const ROOT = NodePath.resolve(import.meta.dirname, "..");
const BUDGET = "src/provider/agentContextBudget.json";
const BUDGET_TEST = "src/provider/AgentContextBudget.test.ts";

const git = (root: string, args: ReadonlyArray<string>) =>
  NodeChildProcess.execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

/** Source, tests and the transcripts of what Mooring sends to agents; the catalogs are renamed by key. */
function sourceFiles(root: string): ReadonlyArray<string> {
  return git(root, ["ls-files", "-z", "--", "apps", "packages", "evals"])
    .split("\0")
    .filter(
      (file) =>
        /\.(?:tsx?|mjs|html|webmanifest)$/.test(file) ||
        /\/testkit\/fixtures\/.*\.ndjson$/.test(file),
    )
    .filter((file) => NodeFS.existsSync(NodePath.join(root, file)));
}

/** Runs `use` on every source file that mentions a name, with the spans that hold its text. */
function eachSource(
  root: string,
  use: (file: string, source: string, spans: ReturnType<typeof textSpans>) => void,
): void {
  for (const file of sourceFiles(root)) {
    const source = NodeFS.readFileSync(NodePath.join(root, file), "utf8");
    if (/T3|t3/.test(source)) use(file, source, textSpans(source, file));
  }
}

/** Renames the source and returns the files it changed. */
export function brandSource(root: string): ReadonlyArray<string> {
  if (git(root, ["status", "--porcelain"]) !== "") {
    throw new Error("The working tree has uncommitted changes. Commit or stash them first.");
  }
  const changed: Array<string> = [];
  eachSource(root, (file, source, spans) => {
    const branded = brandText(source, file, spans);
    if (branded === source) return;
    NodeFS.writeFileSync(NodePath.join(root, file), branded);
    changed.push(file);
  });
  return changed;
}

/** Everything in a message that has upstream's name in it, such as "T3", "t3.json" or "t3://". */
const names = (value: unknown) =>
  [
    ...(JSON.stringify(value) ?? "").matchAll(/[\w./:@]*t3(?: Code| Connect| Tools|[\w./:@]*)/gi),
  ].map(([name]) => name.replace(/[.:]+$/, ""));

/** Whether `found` has a name more often than `known` does. */
const hasOther = (found: ReadonlyArray<string>, known: ReadonlyArray<string>) =>
  found.some(
    (name) => found.filter((x) => x === name).length > known.filter((x) => x === name).length,
  );

/** Names no exception covers in the source and the English catalogs, and names a translation has beyond its English. */
export function auditBranding(
  root = ROOT,
  apps: ReadonlyArray<string> = CATALOG_APPS,
): ReadonlyArray<string> {
  const findings: Array<string> = [];
  eachSource(root, (file, source, spans) => {
    for (const text of leftoverBrands(source, file, spans)) findings.push(`${file}: ${text}`);
  });
  for (const app of apps) {
    const read = (file: string): Record<string, unknown> =>
      JSON.parse(NodeFS.readFileSync(file, "utf8"));
    const english = read(NodePath.join(root, app, "src/i18n/translations/en.json"));
    for (const file of catalogFiles(app, root)) {
      for (const [key, value] of Object.entries(read(file))) {
        const known = names(english[key]);
        const left = file.endsWith("/en.json")
          ? leftoverBrands(JSON.stringify(value), NodePath.relative(root, file)).length > 0
          : hasOther(names(value), known);
        if (left) {
          findings.push(`${NodePath.relative(root, file)}: ${key}: ${JSON.stringify(value)}`);
        }
      }
    }
  }
  return findings;
}

/** The measured budget is only in the test's diff, so read it there and let a second run prove it. */
function updateContextBudget(root: string): void {
  const cwd = NodePath.join(root, "apps/server");
  const run = () => runVitePlus(["test", "run", BUDGET_TEST], cwd);
  const first = run();
  if (first.status === 0) return;
  const measured = [
    ...`${first.stdout}${first.stderr}`.matchAll(/^\+ {3}("\w+Bytes": \d+),?$/gm),
  ].map((match) => `  ${match[1]}`);
  if (measured.length > 0) {
    NodeFS.writeFileSync(NodePath.join(cwd, BUDGET), `{\n${measured.join(",\n")}\n}\n`);
  }
  const second = run();
  if (second.status !== 0) {
    throw new Error(`Could not update ${BUDGET}\n${second.stdout}${second.stderr}`);
  }
}

function brand(root: string): void {
  const before = CATALOG_APPS.map((app) => {
    const english = generateEnglish(app, root);
    const committed = NodeFS.readFileSync(
      NodePath.join(root, app, "src/i18n/translations/en.json"),
      "utf8",
    );
    if (!NodeUtil.isDeepStrictEqual(JSON.parse(committed), english)) {
      throw new Error(`${app}: en.json is stale. Run scripts/fork-catalog-sync.ts first.`);
    }
    return english;
  });
  const changed = brandSource(root);
  formatFiles(
    changed.filter((file) => !file.endsWith(".ndjson")),
    root,
  );
  const renames = CATALOG_APPS.map((app, index) => {
    const english = generateEnglish(app, root);
    return { app, english, ...pairKeys(before[index]!, english) };
  });
  const unpaired = renames.flatMap(({ app, unpaired }) =>
    unpaired.map((line) => `${app}: ${line}`),
  );
  if (unpaired.length > 0) {
    throw new Error(
      `No catalog was written: these messages have no single partner. Run git restore ., add them to KEY_PAIRS in scripts/fork-brand-catalogs.ts, commit that and try again.\n${unpaired.join("\n")}`,
    );
  }
  const catalogs = renames.flatMap(({ app, english, pairs }) =>
    catalogFiles(app, root).map((file) => {
      const locale = NodePath.basename(file, ".json");
      const catalog = NodeFS.readFileSync(file, "utf8");
      return { file, text: rekeyCatalog(catalog, locale, pairs, english) };
    }),
  );
  for (const { file, text } of catalogs) NodeFS.writeFileSync(file, text);
  formatFiles(
    catalogs.map(({ file }) => file),
    root,
  );
  updateContextBudget(root);
  console.log(
    `Renamed ${changed.length} files and ${renames.reduce((sum, { pairs }) => sum + pairs.size, 0)} messages.`,
  );
}

if (import.meta.main) {
  if (!process.argv.includes("--check")) brand(ROOT);
  const findings = auditBranding();
  if (findings.length > 0) {
    console.error(
      `Upstream's names are left in ${findings.length} places. Run scripts/fork-brand.ts, or add a rule or an exception to scripts/fork-brand-rules.ts.\n${findings.join("\n")}`,
    );
    process.exitCode = 1;
  } else {
    console.log("fork-brand: OK, no unexplained upstream names");
  }
}
