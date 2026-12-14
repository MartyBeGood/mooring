// The display names Mooring changes in upstream's text. Identity (paths, ids, schemes, stored or compared values) is not here: it is committed in source, see docs/fork/branding.md.
import ts from "typescript-legacy";

export interface BrandException {
  /** Exact text that keeps upstream's name; a space matches any whitespace. */
  readonly text: string;
  readonly reason: string;
  /** Repository paths, or directory prefixes ending in "/", it is limited to. */
  readonly files?: ReadonlyArray<string>;
}

export const BRAND_EXCEPTIONS: ReadonlyArray<BrandException> = [
  { text: "Unofficial fork of T3 Code", reason: "the disclaimer names upstream" },
  { text: "T3 Tools", reason: "upstream's company" },
  { text: "T3 team", reason: "upstream's team, in the unreachable agent feedback copy" },
  {
    text: "t3 team",
    reason: "search terms of the unreachable agent feedback setting",
    files: [
      "apps/web/src/components/settings/settingsSearch.ts",
      "apps/web/src/i18n/translations/en.json",
    ],
  },
  {
    text: "short report about T3 Code",
    reason: "unreachable agent feedback copy that also names upstream's team",
  },
  {
    text: "report T3 Code problems",
    reason: "unreachable agent feedback copy that also names upstream's team",
  },
  {
    text: "a T3 tool that failed",
    reason: "unreachable agent feedback copy that also names upstream's team",
  },
  { text: "T3 Connect", reason: "upstream's service, which the fork removed" },
  { text: "T3 Code for GitHub", reason: "the registered GitHub App" },
  { text: "T3 Code GNOME extension", reason: "GNOME shows the extension under this name" },
  { text: "T3 Code extension", reason: "GNOME shows the extension under this name" },
  {
    text: "T3 Code SnapShots",
    reason: "the GNOME extension and the KDE helper are installed under this name",
  },
  { text: "T3 Code phone app", reason: "upstream's phone app, the only one with widgets" },
  {
    text: "T3",
    reason: "upstream's phone app, the only one with widgets",
    files: ["apps/server/src/mcp/toolkits/homeWidgets/"],
  },
  {
    text: "T3",
    reason: "schema text of upstream's t3.json file format",
    files: ["packages/contracts/src/t3ProjectFile.ts"],
  },
  { text: "unknown-t3", reason: "a value on the wire" },
  { text: "= T3;", reason: "the global that workflow files import from" },
  { text: "Namespace T3", reason: "a PowerShell namespace the script refers to again" },
  { text: "t3 checkpoint", reason: "message of stored checkpoint commits" },
  {
    text: "T3 Code",
    reason: "input of the test, or compared in an encoded form",
    files: [
      "apps/server/src/speech/SpeechService.test.ts",
      "packages/client-runtime/src/authorization/remote.test.ts",
      "packages/shared/src/paletteSearch.test.ts",
      "packages/shared/src/speech.test.ts",
      "packages/shared/src/t3McpToolPresentation.test.ts",
    ],
  },
  {
    text: "t3 code",
    reason: "input of the test",
    files: ["apps/server/src/speech/SpeechService.test.ts", "packages/shared/src/speech.test.ts"],
  },
  { text: "T3 Code Test", reason: "git author of the replay tests, compared after an escape" },
  {
    text: "npx t3",
    reason: "upstream's npm package",
    files: ["apps/server/src/cli/invocation.test.ts"],
  },
  { text: "http t3", reason: "the MCP server name in a command the user copies" },
  { text: "printenv' t3", reason: "$0 of a shell snippet" },
];

// Where a name may start: not inside a word or a path, but an escape such as \n in a literal does not count as one, and neither does the slash that opens a regular expression.
const T3 = String.raw`(?:(?<![\w/.-])|(?<=\\[nrt])|(?<=[\s(]/)(?=T3 ))T3`;
const COMMAND = String.raw`(?:(?<![\w.@/:="'\\]|npx |-g )|(?<=\\[nrt]|\[1m)|(?<=[\s(]/)(?=t3 [a-z]))t3`;

const RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/<strong>T3<\/strong> Code/g, "<strong>Mooring</strong>"],
  [new RegExp(String.raw`${T3}\s+Code(?!\w)`, "g"), "Mooring"],
  [new RegExp(String.raw`${T3}(?=-(?!code)[a-z])`, "g"), "Mooring"],
  [new RegExp(String.raw`${T3}(?![\w+-]|\.\w)`, "g"), "Mooring"],
  // The command, anywhere but in a path, a package spec, a key or a quoted name.
  [
    new RegExp(String.raw`${COMMAND}(?![\w@/=#-]|\.\w|:(?!\s)|(?<=[{,]\s*t3):|\\/)`, "g"),
    "mooring",
  ],
  [/(?<=["'\x60(])t3(?= )/g, "mooring"],
];

/** Every spelling of the names, so wording the rules do not know fails the audit. */
const LEFTOVER = new RegExp(
  String.raw`${T3}(?:(?![\w+-]|\.\w)|-(?!code)[a-z])|${COMMAND}(?![\w@/=#-]|\.\w|:(?!\s)|(?<=[{,]\s*t3):|\\/)|(?<![\w/.-])t3 `,
  "g",
);

const appliesTo = (exception: BrandException, file: string) =>
  exception.files?.some((entry) =>
    entry.endsWith("/") ? file.startsWith(entry) : file === entry,
  ) ?? true;

type Span = { readonly start: number; readonly end: number };

/** The spans of `text` that an exception covers. */
function exceptedSpans(text: string, file: string): ReadonlyArray<Span> {
  return BRAND_EXCEPTIONS.filter((exception) => appliesTo(exception, file)).flatMap((exception) => {
    const pattern = exception.text
      .split(" ")
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("\\s+");
    return [...text.matchAll(new RegExp(pattern, "g"))].map((match) => ({
      start: match.index,
      end: match.index + match[0].length,
    }));
  });
}

const overlaps = (spans: ReadonlyArray<Span>, { start, end }: Span) =>
  spans.some((span) => span.start < end && start < span.end);

/** Whether `span` is a whole literal in lower case, such as the "t3" of a package name. */
const isWholeLiteral = (source: string, { start, end }: Span, spans: ReadonlyArray<Span>) =>
  source.slice(start, end) === "t3" &&
  spans.some((span) => span.start === start - 1 && span.end === end + 1);

export function brandEdits(
  text: string,
  file: string,
  spans: ReadonlyArray<Span>,
): ReadonlyArray<Span & { readonly replacement: string }> {
  const excepted = exceptedSpans(text, file);
  const edits: Array<Span & { readonly replacement: string }> = [];
  for (const [pattern, replacement] of RULES) {
    for (const match of text.matchAll(pattern)) {
      const edit = { start: match.index, end: match.index + match[0].length, replacement };
      if (
        spans.some((span) => span.start <= edit.start && edit.end <= span.end) &&
        !isWholeLiteral(text, edit, spans) &&
        !overlaps(excepted, edit) &&
        !overlaps(edits, edit)
      ) {
        edits.push(edit);
      }
    }
  }
  return edits.toSorted((a, b) => b.start - a.start);
}

/** Renames the text of a file, or a plain string when `spans` is left out. `file` is its repository path. */
export function brandText(
  text: string,
  file: string,
  spans: ReadonlyArray<Span> = [{ start: 0, end: text.length }],
): string {
  let result = text;
  for (const { start, end, replacement } of brandEdits(text, file, spans)) {
    result = result.slice(0, start) + replacement + result.slice(end);
  }
  return result;
}

/** The brand forms left in the text of a file that no exception covers. */
export function leftoverBrands(
  text: string,
  file: string,
  spans: ReadonlyArray<Span> = [{ start: 0, end: text.length }],
): ReadonlyArray<string> {
  const excepted = exceptedSpans(text, file);
  return [...text.matchAll(LEFTOVER)]
    .map((match) => ({ start: match.index, end: match.index + match[0].length }))
    .filter(
      (found) =>
        spans.some((span) => span.start <= found.start && found.end <= span.end) &&
        !isWholeLiteral(text, found, spans) &&
        !overlaps(excepted, found),
    )
    .map(({ start }) =>
      text
        .slice(Math.max(0, start - 60), start + 60)
        .replace(/\s+/g, " ")
        .trim(),
    );
}

const isTest = (file: string) =>
  /\.test\.|\/(?:stories|testkit|test|scenarios|benchmarks)\//.test(file);

const isContext = (node: ts.Node) => {
  const { parent } = node;
  return (
    (ts.isPropertyAssignment(parent) || ts.isJsxAttribute(parent)) &&
    parent.initializer === node &&
    parent.name.getText() === "context"
  );
};

/** The spans of a file that hold text: whole for HTML and JSON, else strings, templates, JSX text and, in tests, regular expressions. */
export function textSpans(source: string, file: string): ReadonlyArray<Span> {
  if (!/\.(?:tsx?|mjs)$/.test(file)) return [{ start: 0, end: source.length }];
  const kind = file.endsWith("x")
    ? ts.ScriptKind.TSX
    : file.endsWith(".mjs")
      ? ts.ScriptKind.JS
      : ts.ScriptKind.TS;
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const spans: Array<Span> = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node) ||
      ts.isJsxText(node) ||
      (isTest(file) && ts.isRegularExpressionLiteral(node))
    ) {
      if (!isContext(node)) spans.push({ start: node.getStart(parsed), end: node.end });
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return spans;
}
