// oxlint-disable effecttsgo/node-builtin-import -- The tool under test is synchronous.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { assert, describe, it } from "@effect/vitest";

import { BRAND_EXCEPTIONS, brandText, leftoverBrands, textSpans } from "./fork-brand-rules.ts";
import { auditBranding, brandSource } from "./fork-brand.ts";

const brandCode = (source: string, file = "a.ts") =>
  brandText(source, file, textSpans(source, file));

describe("brandText", () => {
  it.each([
    ["Restart T3 Code.", "Restart Mooring."],
    ["T3 Code's data in the T3 home", "Mooring's data in the Mooring home"],
    ["a T3-owned prompt", "a Mooring-owned prompt"],
    ["\\nT3 Code devices", "\\nMooring devices"],
    ["<strong>T3</strong> Code", "<strong>Mooring</strong>"],
    ["Install the t3 command", "Install the mooring command"],
    ["run `t3 serve` or `t3`", "run `mooring serve` or `mooring`"],
    ["'t3 pair'", "'mooring pair'"],
    ["Run t3. Then use t3: it", "Run mooring. Then use mooring: it"],
  ])("renames %s", (text, expected) => {
    assert.strictEqual(brandText(text, "a.ts"), expected);
    assert.deepStrictEqual(leftoverBrands(expected, "a.ts"), []);
  });

  it.each([
    "t3-code",
    "t3_feedback",
    "t3code://open",
    "T3CODE_HOME",
    "T3_PORT",
    "~/.t3 and ~/.t3/bin/t3",
    "@t3tools/shared",
    "npx t3@latest",
    "t3.json",
    "T3BlbkFJ",
    "NOT3 Code",
    "client_label=T3+Code+Mobile",
    "postMessage({t3:${message}})",
    "postMessage({ proof, t3: ${message} })",
    "T3-code.preview_click",
    String.raw`yyyy]\t3`,
    String.raw`/^t3\/run/`,
  ])("leaves %s", (text) => {
    assert.strictEqual(brandText(text, "a.ts"), text);
  });

  it("keeps every exception, only in its own files", () => {
    for (const { text, files } of BRAND_EXCEPTIONS) {
      const file = files?.[0] ?? "a.ts";
      const sentence = `About ${text} here`;
      assert.strictEqual(brandText(sentence, file), sentence);
      assert.deepStrictEqual(leftoverBrands(sentence, file), []);
    }
    assert.strictEqual(brandText("T3 widgets", "a.ts"), "Mooring widgets");
  });

  it("changes only text in code", () => {
    assert.strictEqual(
      brandCode('// T3 Code\nconst T3 = { t3: "t3", say: `T3 Code ${T3} t3 up` }; /T3 Code/;'),
      '// T3 Code\nconst T3 = { t3: "t3", say: `Mooring ${T3} mooring up` }; /T3 Code/;',
    );
    assert.strictEqual(
      brandCode("match(/T3 Code/, /t3 up/);", "a.test.ts"),
      "match(/Mooring/, /mooring up/);",
    );
    assert.strictEqual(
      brandCode("<b title='T3 Code'>T3 Code</b>;", "a.tsx"),
      "<b title='Mooring'>Mooring</b>;",
    );
  });

  it("keeps the context of a message, which is part of its key", () => {
    const option = 'gt("Home", { context: "T3 Code page" });';
    const element = '<T context="T3 Code page">Home</T>;';
    assert.strictEqual(brandCode(option), option);
    assert.strictEqual(brandCode(element, "a.tsx"), element);
  });
});

describe("in a repository", () => {
  const withRepository = (run: (root: string, git: (...args: Array<string>) => void) => void) => {
    const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "fork-brand-"));
    const git = (...args: Array<string>) =>
      void NodeChildProcess.execFileSync(
        "git",
        [
          "-c",
          "user.name=t",
          "-c",
          "user.email=t@example.invalid",
          "-c",
          "commit.gpgsign=false",
          ...args,
        ],
        { cwd: root },
      );
    try {
      NodeFS.mkdirSync(NodePath.join(root, "apps/x/src/i18n/translations"), { recursive: true });
      NodeFS.writeFileSync(NodePath.join(root, "apps/x/src/a.ts"), 'export const a = "T3 Code";\n');
      const catalogs = NodePath.join(root, "apps/x/src/i18n/translations");
      NodeFS.writeFileSync(
        NodePath.join(catalogs, "en.json"),
        '{ "a": "Open", "b": "T3 Connect" }',
      );
      NodeFS.writeFileSync(
        NodePath.join(catalogs, "de.json"),
        '{ "a": "Öffnen", "b": "T3 Connect" }',
      );
      git("init", "-q");
      git("add", "-A");
      git("commit", "-qm", "upstream");
      run(root, git);
    } finally {
      NodeFS.rmSync(root, { recursive: true, force: true });
    }
  };

  it("renames once and finds nothing the second time", () => {
    withRepository((root, git) => {
      assert.deepStrictEqual(auditBranding(root, ["apps/x"]), [
        'apps/x/src/a.ts: export const a = "T3 Code";',
      ]);
      assert.deepStrictEqual(brandSource(root), ["apps/x/src/a.ts"]);
      assert.deepStrictEqual(auditBranding(root, ["apps/x"]), []);
      git("commit", "-qam", "generated");
      assert.deepStrictEqual(brandSource(root), []);
    });
  });

  it("refuses a dirty tree and writes nothing", () => {
    withRepository((root) => {
      NodeFS.writeFileSync(NodePath.join(root, "mine.txt"), "work");
      assert.throws(() => brandSource(root), /uncommitted changes/);
      assert.include(
        NodeFS.readFileSync(NodePath.join(root, "apps/x/src/a.ts"), "utf8"),
        "T3 Code",
      );
    });
  });

  it("reports a name left in the English catalog", () => {
    withRepository((root) => {
      brandSource(root);
      const en = NodePath.join(root, "apps/x/src/i18n/translations/en.json");
      NodeFS.writeFileSync(en, '{ "a": "Open T3 Code", "b": "T3 Connect" }');
      assert.deepStrictEqual(auditBranding(root, ["apps/x"]), [
        'apps/x/src/i18n/translations/en.json: a: "Open T3 Code"',
      ]);
    });
  });

  it("reports a translation that keeps the name its English lost", () => {
    withRepository((root) => {
      brandSource(root);
      const de = NodePath.join(root, "apps/x/src/i18n/translations/de.json");
      NodeFS.writeFileSync(de, '{ "a": "Den t3-Befehl öffnen", "b": "T3 Connect" }');
      assert.deepStrictEqual(auditBranding(root, ["apps/x"]), [
        'apps/x/src/i18n/translations/de.json: a: "Den t3-Befehl öffnen"',
      ]);
      NodeFS.writeFileSync(de, '{ "a": "Öffnen", "b": "T3 Connect in T3 Code" }');
      assert.lengthOf(auditBranding(root, ["apps/x"]), 1);
      NodeFS.writeFileSync(de, '{ "a": "Öffnen", "b": "T3 Code" }');
      assert.lengthOf(auditBranding(root, ["apps/x"]), 1);
    });
  });
});
