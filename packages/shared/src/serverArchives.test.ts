import { describe, expect, it } from "vite-plus/test";

import { serverArchiveChecksums, serverArchiveFileName } from "./serverArchives.ts";

describe("serverArchives", () => {
  it("names archives mooring-<version>-<key>.tar.gz", () => {
    expect(serverArchiveFileName("0.1.14", "linux-x64")).toBe("mooring-0.1.14-linux-x64.tar.gz");
  });

  it("keeps only this version's bundled keys", () => {
    const checksums = serverArchiveChecksums(
      "0.1.14",
      [
        `${"A".repeat(64)}  mooring-0.1.14-linux-x64.tar.gz`,
        `${"b".repeat(64)} *mooring-0.1.14-linux-arm64.tar.gz`,
        `${"c".repeat(64)}  mooring-0.1.13-linux-x64.tar.gz`,
        `${"d".repeat(64)}  mooring-0.1.14-darwin-arm64.tar.gz`,
        `${"e".repeat(64)}  t3-0.1.14-linux-x64.tar.gz`,
        "zz mooring-0.1.14-linux-x64.tar.gz",
      ].join("\n"),
    );
    expect(new Map(checksums)).toEqual(
      new Map([
        ["linux-x64", "a".repeat(64)],
        ["linux-arm64", "b".repeat(64)],
      ]),
    );
  });

  it("is empty for an empty file", () => {
    expect(serverArchiveChecksums("0.1.14", "").size).toBe(0);
  });
});
