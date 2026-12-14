import { render } from "../test/render";
import { useMessages } from "gt-react";
import { expect, it } from "vite-plus/test";

import { resolveVersionMismatch } from "./versionSkew";

function MismatchHint() {
  const resolve = useMessages();
  return <p>{resolveVersionMismatch("0.0.33", "0.0.34", resolve)?.hint}</p>;
}

it("carries the German version-mismatch hint over to Mooring", async () => {
  await using screen = await render(<MismatchHint />, { locale: "de" });

  await expect
    .element(
      screen.getByText("Versionskonflikt. Bringe Client und Server auf dieselbe Mooring-Version."),
    )
    .toBeVisible();
});
