// Carries translations over to renamed messages. A GT key is a hash of the English message, so a rename changes the key and an entry left under the old one falls back to English without an error.
import * as NodeUtil from "node:util";

import { brandText } from "./fork-brand-rules.ts";
import { catalogEntries, joinCatalog } from "./fork-catalog-sync.ts";

type Catalog = Readonly<Record<string, unknown>>;

/** Word forms a plain rename gets wrong, applied before it. */
const LOCALE_RULES: Readonly<Record<string, ReadonlyArray<readonly [RegExp, string]>>> = {
  de: [[/T3(?:[- ]Code)?-(?=\p{L}|\s)/gu, "Mooring-"]],
  sv: [
    [/T3(?:[- ]Code)?-(?=\p{L})/gu, "Mooring-"],
    [/T3 Codes|T3:s/g, "Moorings"],
  ],
  // The particles after a name that ends in a consonant.
  ko: [
    [/`t3`를/g, "`mooring`을"],
    [/`t3`로(?![가-힣])/g, "`mooring`으로"],
    [/T3(?: Code)?를/g, "Mooring을"],
    [/T3(?: Code)?가/g, "Mooring이"],
    [/T3(?: Code)?는/g, "Mooring은"],
    [/T3(?: Code)?로(?![가-힣])/g, "Mooring으로"],
    [/T3(?: Code)?와/g, "Mooring과"],
  ],
};

/** The command in a German compound, which the source rules leave alone because it looks like a file name there. */
const COMMAND_WORD = /(?<![\w.@/-])t3(?=-\p{Lu})/gu;

/** Old key to new key, for a message whose pair the English text cannot tell. */
const KEY_PAIRS: Readonly<Record<string, string>> = {};

const mapStrings = (value: unknown, change: (text: string) => string): unknown => {
  if (typeof value === "string") return change(value);
  if (Array.isArray(value)) return value.map((entry) => mapStrings(entry, change));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, mapStrings(entry, change)]),
  );
};

/** Joins neighbouring strings: formatting the source can split a text differently. */
const joinText = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    const joined: Array<unknown> = [];
    for (const entry of value.map(joinText)) {
      const last = joined.at(-1);
      if (typeof entry === "string" && typeof last === "string")
        joined[joined.length - 1] = last + entry;
      else joined.push(entry);
    }
    return joined;
  }
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, joinText(entry)]));
};

const brandMessage = (value: unknown, locale: string) =>
  mapStrings(value, (text) => {
    const formed = (LOCALE_RULES[locale] ?? []).reduce(
      (result, [pattern, replacement]) => result.replace(pattern, replacement),
      text,
    );
    return brandText(formed.replace(COMMAND_WORD, "mooring"), "");
  });

/** Pairs every message that lost its key with the one message that has its renamed English. Anything without exactly one partner is returned as unpaired: KEY_PAIRS has to name it. */
export function pairKeys(
  before: Catalog,
  after: Catalog,
  known: Readonly<Record<string, string>> = KEY_PAIRS,
): { readonly pairs: ReadonlyMap<string, string>; readonly unpaired: ReadonlyArray<string> } {
  const text = (value: unknown) => JSON.stringify(joinText(value));
  const pairs = new Map(
    Object.entries(known).filter(([from, to]) => from in before && to in after),
  );
  const taken = new Set(pairs.values());
  const removed = Map.groupBy(
    Object.keys(before).filter((key) => !(key in after) && !pairs.has(key)),
    (key) => text(brandMessage(before[key], "en")),
  );
  const added = Map.groupBy(
    Object.keys(after).filter((key) => !(key in before) && !taken.has(key)),
    (key) => text(after[key]),
  );
  const unpaired: Array<string> = [];
  for (const [english, from] of removed) {
    const to = added.get(english) ?? [];
    if (from.length === 1 && to.length === 1) pairs.set(from[0]!, to[0]!);
    else unpaired.push(...from.map((key) => `removed ${key} ${english}`));
  }
  for (const [english, to] of added) {
    if (removed.get(english)?.length !== 1 || to.length !== 1) {
      unpaired.push(...to.map((key) => `added ${key} ${english}`));
    }
  }
  return { pairs, unpaired };
}

/** The catalog of one locale with every paired entry renamed in place. Other entries keep their exact text. */
export function rekeyCatalog(
  catalog: string,
  locale: string,
  pairs: ReadonlyMap<string, string>,
  english: Catalog,
): string {
  const values: Catalog = JSON.parse(catalog);
  const entries = new Map<string, string>();
  for (const [key, text] of catalogEntries(catalog)) {
    const next = pairs.get(key);
    if (next === undefined) entries.set(key, text);
    // KEY_PAIRS can lead two messages to one key: the first translation stays, and one that already had the key wins.
    else if (!(next in values) && !entries.has(next)) {
      const value = locale === "en" ? english[next] : brandMessage(values[key], locale);
      entries.set(next, `  "${next}": ${JSON.stringify(value)}`);
    }
  }
  const result = joinCatalog(entries);
  if (
    !NodeUtil.isDeepStrictEqual(
      new Set(Object.keys(JSON.parse(result))),
      new Set(Object.keys(english)),
    )
  ) {
    throw new Error(`${locale}: the keys differ from the generated English catalog`);
  }
  return result;
}
