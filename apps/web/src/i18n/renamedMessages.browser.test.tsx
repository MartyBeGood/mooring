import { T, Var, msg, part, plural, useGT, useMessages } from "gt-react";
import { expect, it } from "vite-plus/test";

import { render } from "../../test/render";

const plain = msg(
  "Version mismatch. Try syncing the client and server to the same Mooring version.",
);
const counted = (count: number) =>
  msg`${plural(
    { count },
    {
      one: part`Mooring removed ${{ count }} hidden character. Read the prompt before you send it.`,
      other: part`Mooring removed ${{ count }} hidden characters. Read the prompt before you send it.`,
    },
  )}`;

// Copies of messages the app shows: one of each kind whose key changes with the product name.
function Messages() {
  const gt = useGT();
  const m = useMessages();
  return (
    <ul>
      <li>{m(plain)}</li>
      <li>{gt`Mooring on ${{ host: "box" }} did not answer`}</li>
      <li>{m(counted(2))}</li>
      <li>
        <T>
          Let Mooring read <Var>{"Safari"}</Var>&rsquo;s cookies
        </T>
      </li>
      <li>
        <T>
          Added to <Var>{"~/.zshrc"}</Var>. Open a new terminal to use{" "}
          <code className="font-mono">mooring</code>.
        </T>
      </li>
      <li>
        <T context="agent MCP server already added to T3 Code">Added</T>
      </li>
    </ul>
  );
}

// The fork renames the product, so both names pass; English means the key was lost.
it("finds the German text of each kind of renamed message", async () => {
  await using screen = await render(<Messages />, { locale: "de" });
  const texts = () =>
    screen
      .getByRole("listitem")
      .elements()
      .map((item) =>
        item.textContent.replace(/T3[- ]Code|Mooring/, "NAME").replace(/t3|mooring/, "cli"),
      );

  await expect
    .poll(texts)
    .toEqual([
      "Versionskonflikt. Bringe Client und Server auf dieselbe NAME-Version.",
      "NAME auf box hat nicht geantwortet",
      "NAME hat 2 versteckte Zeichen entfernt. Lies den Prompt, bevor du ihn sendest.",
      "NAME die Cookies von Safari lesen lassen",
      "Zu ~/.zshrc hinzugefügt. Öffne ein neues Terminal, um cli zu verwenden.",
      "Hinzugefügt",
    ]);
});
