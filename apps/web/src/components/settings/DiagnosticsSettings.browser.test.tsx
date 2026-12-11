import { render } from "../../../test/render";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { StatBlock } from "./DiagnosticsSettings";

it("names diagnostics stat details buttons in the selected language", async () => {
  await using _screen = await render(
    <StatBlock label="Arbeitsspeicher" value="1 GB" tooltip="Gesamter Arbeitsspeicher" />,
    { locale: "de" },
  );

  await expect
    .element(page.getByRole("button", { name: /Arbeitsspeicher/ }))
    .toHaveAccessibleName("Details zu Arbeitsspeicher");
});
