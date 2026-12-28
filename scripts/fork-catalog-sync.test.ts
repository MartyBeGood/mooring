// oxlint-disable effecttsgo/node-builtin-import -- The tool under test is synchronous.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { assert, it } from "@effect/vitest";

import { generateEnglish, syncApp, syncCatalog } from "./fork-catalog-sync.ts";

const CATALOG = `{
  "b2": "Zwei",
  "a1": [
    "Hallo ",
    ["name"]
  ],
  "c3": "Drei"
}
`;

const withApp = (run: (root: string, file: string) => void) => {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "fork-catalog-sync-"));
  try {
    const directory = NodePath.join(root, "app/src/i18n/translations");
    NodeFS.mkdirSync(directory, { recursive: true });
    const file = NodePath.join(directory, "de.json");
    NodeFS.writeFileSync(file, CATALOG);
    run(root, file);
  } finally {
    NodeFS.rmSync(root, { recursive: true, force: true });
  }
};

it("drops a stale key and keeps the text and order of the others", () => {
  assert.strictEqual(
    syncCatalog(CATALOG, ["a1", "b2"], new Map()),
    `{\n  "b2": "Zwei",\n  "a1": [\n    "Hallo ",\n    ["name"]\n  ]\n}\n`,
  );
  assert.strictEqual(syncCatalog(CATALOG, ["a1", "b2", "c3"], new Map()), CATALOG);
});

it("adds a key after its generated neighbour", () => {
  assert.strictEqual(
    syncCatalog(
      CATALOG,
      ["n0", "a1", "n1", "n2", "b2", "c3"],
      new Map<string, unknown>([
        ["n0", "First"],
        ["n1", ["x"]],
        ["n2", "Y"],
      ]),
    ),
    `{\n  "n0": "First",\n  "b2": "Zwei",\n  "a1": [\n    "Hallo ",\n    ["name"]\n  ],\n  "n1": ["x"],\n  "n2": "Y",\n  "c3": "Drei"\n}\n`,
  );
});

it("reports a missing key and writes it only when asked to", () => {
  const english = { b2: "Two", a1: "x", c3: "Three", d4: "Four" };
  withApp((root, file) => {
    const reported = syncApp("app", english, { add: false, root });
    assert.deepStrictEqual([...reported.missing], [["d4", "Four"]]);
    assert.strictEqual(NodeFS.readFileSync(file, "utf8"), CATALOG);
    assert.deepStrictEqual(syncApp("app", english, { add: true, root }).changed, [file]);
    assert.strictEqual(JSON.parse(NodeFS.readFileSync(file, "utf8")).d4, "Four");
  });
});

it("takes the translation of a missing key from another commit", () => {
  withApp((root, file) => {
    const git = (...args: Array<string>) =>
      NodeChildProcess.execFileSync(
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
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "fork");
    NodeFS.writeFileSync(file, '{\n  "b2": "Zwei"\n}\n');
    const english = { b2: "Two", c3: "Three", d4: "Four" };
    const { missing } = syncApp("app", english, { add: false, from: "HEAD", root });
    assert.deepStrictEqual([...missing.keys()], ["d4"]);
    assert.strictEqual(
      NodeFS.readFileSync(file, "utf8"),
      '{\n  "b2": "Zwei",\n  "c3": "Drei"\n}\n',
    );
    NodeFS.writeFileSync(
      NodePath.join(NodePath.dirname(file), "nl.json"),
      '{\n  "b2": "Twee"\n}\n',
    );
    const added = syncApp("app", english, { add: false, from: "HEAD", root });
    assert.deepStrictEqual([...added.missing.keys()], ["d4", "c3"]);
    assert.throws(() => syncApp("app", english, { add: false, from: "gone", root }), /gone/);
  });
});

it("throws for an app gt cannot generate", () => {
  assert.throws(() => generateEnglish("no-such-app"));
});
