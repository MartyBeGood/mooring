/// <reference lib="dom" />
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { T3_HOME } from "../e2e.config.ts";
import { rpcClient, runPromise, test, WEB } from "./t3.ts";

const SETTINGS_SECTIONS = [
  "General",
  "Appearance",
  "Chat",
  "Diffs & pull requests",
  "Keybindings",
  "Voice",
  "SnapShots",
  "Providers",
  "Threads",
  "Browser",
  "Devices",
  "Scheduled tasks",
  "Projects",
  "Source control & issues",
  "Worktrees",
  "Environments",
  "Sharing & access",
  "Maintenance",
  "Labs",
  "About",
  "Archive",
] as const;

test("Mooring egress session", WEB, async ({ t3, app, browser, screen }) => {
  const project = await t3.project("egress", { "notes.txt": "before\n" });
  const thread = await t3.thread({ project, title: "Egress", messages: ["first"] });
  await runPromise(
    FileSystem.FileSystem.use((fs) => fs.writeFileString(`${project}/notes.txt`, "after\n")),
  );

  await t3.open(thread);
  await screen.getByText("first", { exact: true }).first().waitFor();
  await screen.getByRole("button", "Toggle right panel").tap();
  await screen.getByText("Diff", { exact: true }).tap();
  await screen.getByRole("button", "Expand notes.txt").waitFor();
  await app.screenshot("diff");

  await t3.open("/settings/general");
  const breadcrumb = screen.getByRole("navigation", "Settings breadcrumb");
  for (const section of SETTINGS_SECTIONS) {
    await screen.getByRole("button", section, { exact: true }).tap();
    await breadcrumb.getByText(section, { exact: true }).waitFor();
  }
  await t3.open("/settings/diagnostics");
  await breadcrumb.getByText("Diagnostics", { exact: true }).waitFor();

  const unknownThreadId = "00000000-0000-4000-8000-000000000001";
  await t3.open({ threadId: unknownThreadId });
  await expect.poll(() => browser.evaluate(() => location.pathname)).not.toContain(unknownThreadId);
  await app.screenshot("unknown-thread");

  await runPromise(
    Effect.gen(function* () {
      const client = yield* rpcClient(T3_HOME, app.baseUrl ?? "");
      yield* client["server.updateSettings"]({
        patch: {},
        providerInstanceMutation: {
          operation: "upsert",
          instanceId: ProviderInstanceId.make("codex"),
          instance: {
            driver: ProviderDriverKind.make("codex"),
            enabled: true,
            config: { binaryPath: `${T3_HOME}/bin/no-model` },
          },
        },
      });
    }).pipe(Effect.scoped),
  );

  await t3.open(thread);
  await screen.getByRole("button", "New thread in egress", { exact: true }).tap();
  await browser.locator("[data-chat-provider-model-picker]").tap();
  await screen.getByRole("button", /^Codex: Unavailable/).tap();
  await screen.getByText(/Codex app-server provider probe failed/).waitFor();
  await app.screenshot("codex-probe-error");
  await browser.keyboard.press("Escape");
});
