import { assert, it } from "@effect/vitest";

import { pairKeys, rekeyCatalog } from "./fork-brand-catalogs.ts";

const catalog = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const pair = (before: Record<string, unknown>, after: Record<string, unknown>) => {
  const { pairs, unpaired } = pairKeys(before, after);
  return { pairs: Object.fromEntries(pairs), unpaired };
};

it("pairs each kind of message with its renamed English", () => {
  const plural = (name: string) => [
    ["count", "plural", { one: `${name} file`, other: `${name} files` }],
  ];
  const code = (command: string) => ["Run ", { t: "code", i: 1, c: command }, " again"];
  assert.deepStrictEqual(
    pair(
      {
        a: "Open T3 Code",
        b: ["T3 on ", ["host"]],
        c: plural("T3 Code"),
        d: code("t3 serve"),
        same: "Open",
      },
      {
        w: code("mooring serve"),
        x: plural("Mooring"),
        y: ["Mooring on ", ["host"]],
        z: "Open Mooring",
        same: "Open",
      },
    ),
    { pairs: { a: "z", b: "y", c: "x", d: "w" }, unpaired: [] },
  );
});

it("pairs a message that formatting split differently", () => {
  assert.deepStrictEqual(
    pair({ a: ["Use T3 Code or", " ", ["name"]] }, { b: ["Use Mooring or ", ["name"]] }),
    { pairs: { a: "b" }, unpaired: [] },
  );
});

it("reports a message without exactly one partner", () => {
  const twice = pair({ a: "T3 Code", b: "T3" }, { c: "Mooring", d: "Mooring" });
  assert.deepStrictEqual(twice.pairs, {});
  assert.lengthOf(twice.unpaired, 4);

  const collision = pair({ a: "Open T3 Code", b: "Open Mooring" }, { b: "Open Mooring" });
  assert.deepStrictEqual(collision, { pairs: {}, unpaired: ['removed a "Open Mooring"'] });

  assert.deepStrictEqual(pair({}, { n: "New" }).unpaired, ['added n "New"']);
});

it("takes the pairs it is given for messages the English cannot tell apart", () => {
  const { pairs, unpaired } = pairKeys(
    { a: "T3 Code", b: "T3" },
    { c: "Mooring", d: "Mooring" },
    { a: "d", b: "c" },
  );
  assert.deepStrictEqual(
    [...pairs],
    [
      ["a", "d"],
      ["b", "c"],
    ],
  );
  assert.deepStrictEqual(unpaired, []);
});

it("renames a translation in place with the word forms of its language", () => {
  const rekey = (locale: string, text: string) =>
    JSON.parse(rekeyCatalog(catalog({ a: text }), locale, new Map([["a", "b"]]), { b: "" })).b;
  assert.strictEqual(
    rekey("de", "Der T3-Code-Server und der t3-Befehl"),
    "Der Mooring-Server und der mooring-Befehl",
  );
  assert.strictEqual(rekey("de", "T3-Code- oder VS-Code-Dateien"), "Mooring- oder VS-Code-Dateien");
  assert.strictEqual(rekey("sv", "T3 Codes data i en T3-tråd"), "Moorings data i en Mooring-tråd");
  assert.strictEqual(rekey("ko", "T3 Code가 `t3`를"), "Mooring이 `mooring`을");
  assert.strictEqual(rekey("es", "el estado del comando t3."), "el estado del comando mooring.");
  assert.strictEqual(rekey("en", "T3 Code"), "");
});

it("keeps the order and text of other entries and refuses a wrong set of keys", () => {
  const before = '{\n  "k": ["Kept ",   ["n"]],\n  "a": "T3 Code öffnen"\n}\n';
  const pairs = new Map([["a", "b"]]);
  assert.strictEqual(
    rekeyCatalog(before, "de", pairs, { b: "Open Mooring", k: "" }),
    '{\n  "k": ["Kept ",   ["n"]],\n  "b": "Mooring öffnen"\n}\n',
  );
  assert.throws(() => rekeyCatalog(before, "de", pairs, { b: "" }), /de: the keys differ/);
});

it("keeps the translation a key already has when a renamed message leads to it", () => {
  const pairs = new Map([["a", "b"]]);
  const rekey = (value: unknown) =>
    JSON.parse(rekeyCatalog(catalog(value), "de", pairs, { b: "Open Mooring" }));
  assert.deepStrictEqual(rekey({ a: "T3 Code auf", b: "Mooring öffnen" }), { b: "Mooring öffnen" });
  assert.deepStrictEqual(rekey({ b: "Mooring öffnen", a: "T3 Code auf" }), { b: "Mooring öffnen" });
});
