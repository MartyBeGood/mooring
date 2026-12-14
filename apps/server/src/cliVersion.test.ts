import { afterEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../package.json", () => ({ default: { version: "1.2.3" } }));

import { printCliVersion } from "./cliVersion.ts";

describe("printCliVersion", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("prints the mooring name and version without colour", () => {
    vi.stubEnv("NO_COLOR", "1");
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    printCliVersion();
    expect(write).toHaveBeenCalledWith("mooring v1.2.3\n");
  });
});
