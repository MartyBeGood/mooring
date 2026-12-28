#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A one-shot port tool; synchronous Node APIs keep it small.
// Compares Vitest JSON reports with the failures already known on macOS.
// Usage: node scripts/fork-test-report.ts <vitest-json>...
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import knownFailures from "./fork-known-failures.json" with { type: "json" };

export interface KnownFailure {
  readonly file: string;
  readonly test: string;
  readonly reason: string;
}

export interface VitestReport {
  readonly testResults: ReadonlyArray<{
    readonly name: string;
    readonly status: string;
    readonly message?: string;
    readonly assertionResults: ReadonlyArray<{
      readonly title: string;
      readonly fullName: string;
      readonly status: string;
    }>;
  }>;
}

export function compareReports(
  reports: ReadonlyArray<VitestReport>,
  known: ReadonlyArray<KnownFailure>,
) {
  const unexpected: Array<string> = [];
  const nowPassing: Array<string> = [];
  const isKnown = (file: string, title: string) =>
    known.some((entry) => file.endsWith(`/${entry.file}`) && entry.test === title);
  for (const { name, status, message, assertionResults } of reports.flatMap(
    (report) => report.testResults,
  )) {
    const failed = assertionResults.filter((test) => test.status === "failed");
    if (status === "failed" && failed.length === 0) {
      unexpected.push(`${name}: did not load: ${message ?? ""}`);
    }
    for (const test of failed) {
      if (!isKnown(name, test.title)) unexpected.push(`${name}: ${test.fullName}`);
    }
    for (const test of assertionResults) {
      if (test.status === "passed" && isKnown(name, test.title)) {
        nowPassing.push(`${name}: ${test.fullName}`);
      }
    }
  }
  return { unexpected, nowPassing };
}

if (import.meta.main) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error("usage: node scripts/fork-test-report.ts <vitest-json>...");
    process.exit(2);
  }
  const reports = files.map((file): VitestReport =>
    JSON.parse(NodeFS.readFileSync(NodePath.resolve(file), "utf8")),
  );
  const { unexpected, nowPassing } = compareReports(reports, knownFailures);
  for (const line of nowPassing) {
    console.log(`now passes, remove it from fork-known-failures.json: ${line}`);
  }
  for (const line of unexpected) console.error(`unexpected failure: ${line}`);
  console.log(`${unexpected.length} unexpected failures in ${files.length} reports`);
  if (unexpected.length > 0) process.exitCode = 1;
}
