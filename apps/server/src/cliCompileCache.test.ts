import * as NodeModule from "node:module";
import { afterEach, assert, it, vi } from "vite-plus/test";

import { enableCliCompileCache } from "./cliCompileCache.ts";

vi.mock("node:module", { spy: true });

afterEach(() => vi.unstubAllEnvs());

it("caches compiled code under <cache>/mooring/compile-cache", () => {
  vi.stubEnv("XDG_CACHE_HOME", "/cache");
  vi.stubEnv("APPIMAGE", "");
  const enable = vi.spyOn(NodeModule, "enableCompileCache").mockReturnValue({} as never);
  enableCliCompileCache();
  assert.deepEqual(enable.mock.calls[0], ["/cache/mooring/compile-cache"]);
  enable.mockRestore();
});
