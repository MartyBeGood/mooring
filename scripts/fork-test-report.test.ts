import { assert, it } from "@effect/vitest";

import { compareReports, type VitestReport } from "./fork-test-report.ts";

const known = [{ file: "src/a.test.ts", test: "fails on macOS", reason: "macOS" }];
const report = (
  name: string,
  tests: ReadonlyArray<[title: string, status: string]>,
  status = tests.some(([, result]) => result === "failed") ? "failed" : "passed",
): VitestReport => ({
  testResults: [
    {
      name,
      status,
      message: "boom",
      assertionResults: tests.map(([title, result]) => ({
        title,
        fullName: `group ${title}`,
        status: result,
      })),
    },
  ],
});

it("accepts a known failure only in its own file", () => {
  assert.deepStrictEqual(
    compareReports([report("/repo/src/a.test.ts", [["fails on macOS", "failed"]])], known),
    { unexpected: [], nowPassing: [] },
  );
  assert.deepStrictEqual(
    compareReports(
      [
        report("/repo/src/b.test.ts", [["fails on macOS", "failed"]]),
        report("/repo/src/a.test.ts", [["another", "failed"]]),
      ],
      known,
    ).unexpected,
    ["/repo/src/b.test.ts: group fails on macOS", "/repo/src/a.test.ts: group another"],
  );
});

it("reports a file that did not load", () => {
  assert.deepStrictEqual(
    compareReports([report("/repo/src/a.test.ts", [], "failed")], known).unexpected,
    ["/repo/src/a.test.ts: did not load: boom"],
  );
});

it("names a known failure that passes now", () => {
  assert.deepStrictEqual(
    compareReports([report("/repo/src/a.test.ts", [["fails on macOS", "passed"]])], known),
    { unexpected: [], nowPassing: ["/repo/src/a.test.ts: group fails on macOS"] },
  );
});
