import { describe, expect, it } from "vite-plus/test";

import { formatAppDisplayName, resolveWebAppStageLabel } from "./branding.logic";

describe("resolveWebAppStageLabel", () => {
  it("has no stage label for a non-dev build without a hosted channel", () => {
    const stageLabel = resolveWebAppStageLabel({ hostedAppChannel: null, development: false });
    expect(stageLabel).toBe("");
    expect(formatAppDisplayName({ baseName: "Mooring", stageLabel })).toBe("Mooring");
  });

  it("labels a dev build", () => {
    expect(resolveWebAppStageLabel({ hostedAppChannel: null, development: true })).toBe("Dev");
  });
});
