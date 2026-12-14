import { render } from "../test/render";
import { useMessages } from "gt-react";
import { expect, it } from "vite-plus/test";

import { resolveVersionMismatch } from "./versionSkew";

function MismatchHint() {
  const resolve = useMessages();
  return <p>{resolveVersionMismatch("0.0.33", "0.0.34", resolve)?.hint}</p>;
}

it("finds the German version-mismatch hint", async () => {
  await using screen = await render(<MismatchHint />, { locale: "de" });

  await expect
    .element(
      screen.getByText(
        /^Versionskonflikt\. Bringe Client und Server auf dieselbe (?:T3-Code|Mooring)-Version\.$/,
      ),
    )
    .toBeVisible();
});
