import { render, stubGlobal } from "../../../test/render";
import type { DesktopCliCommandState } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { CliCommandSettingsRow } from "./CliCommandSettingsRow";

const state = vi.hoisted(() => ({ cli: null as DesktopCliCommandState | null }));

vi.mock(import("~/state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: (() => ({ data: state.cli, isPending: false })) as never,
}));

const notInstalled = {
  supported: true,
  installedPath: null,
  shadowedBy: null,
  onPath: false,
  pathSetup: null,
} as unknown as DesktopCliCommandState;

it("names the mooring command", async () => {
  using _bridge = stubGlobal("desktopBridge", { cliCommand: {} });
  state.cli = notInstalled;
  await using screen = await render(<CliCommandSettingsRow />);

  await expect.element(screen.getByText("t3 command")).toBeVisible();
  await expect
    .element(screen.getByText("Run T3 Code's CLI as `t3` from any terminal."))
    .toBeVisible();
});

it("names another mooring that shadows this one", async () => {
  using _bridge = stubGlobal("desktopBridge", { cliCommand: {} });
  state.cli = { ...notInstalled, shadowedBy: "/usr/local/bin/mooring" } as DesktopCliCommandState;
  await using screen = await render(<CliCommandSettingsRow />);

  await expect
    .element(
      screen.getByText(
        "Another t3 at /usr/local/bin/mooring runs first in a new terminal. Remove it to use T3 Code's.",
      ),
    )
    .toBeVisible();
});
