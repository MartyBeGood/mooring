import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import { resolveDesktopBaseDir, resolveDesktopStateDir } from "./DesktopStatePaths.ts";

const joinPath = (...segments: string[]) => segments.join("/");

describe("DesktopStatePaths", () => {
  it("defaults the base dir to ~/.local/state/mooring", () => {
    expect(
      resolveDesktopBaseDir({ homeDirectory: "/home/me", joinPath, t3Home: Option.none() }),
    ).toBe("/home/me/.local/state/mooring");
  });

  it("lets T3CODE_HOME override the base dir", () => {
    expect(
      resolveDesktopBaseDir({ homeDirectory: "/home/me", joinPath, t3Home: Option.some("/x") }),
    ).toBe("/x");
  });

  it("keeps userdata when packaged and dev when developing", () => {
    const base = { baseDir: "/b", joinPath, t3Home: Option.none<string>() };
    expect(resolveDesktopStateDir({ ...base, isDevelopment: false })).toBe("/b/userdata");
    expect(resolveDesktopStateDir({ ...base, isDevelopment: true })).toBe("/b/dev");
  });
});
