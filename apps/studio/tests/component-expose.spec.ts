import type { Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Studio } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";
import { Offer } from "./offer";

function Note({ title }: { title: string }) {
  return (
    <Stack gap={4} padding={16}>
      <Text weight="bold">{title}</Text>
      <Text id="hint">Members only</Text>
      <Stack gap={2}>
        <Text>Nothing yet</Text>
      </Stack>
    </Stack>
  );
}

export default function Screen() {
  return (
    <Stack padding={20} gap={12} width={360}>
      <Note title="First" />
      <Note title="Second" />
      <Offer />
    </Stack>
  );
}
`;
const offer = `import { Button, Stack } from "@lesomnus/nox";

export function Offer() {
  return (
    <Stack gap={4}>
      <Button type="button" variant="solid">
        Buy
      </Button>
    </Stack>
  );
}
`;
test.use({ source, files: { "offer.tsx": offer } });

const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Make a property" });
const submit = (page: Page) =>
  dialog(page).getByRole("button", { name: "Make property" }).click();
/** Opens the component of an instance that shows this text. */
async function edit(studio: Studio, text: string, name: string) {
  await studio.click(studio.screen().getByText(text, { exact: true }).first());
  await studio.button("Edit component").click();
  await expect(
    studio.page.getByRole("navigation", { name: "Open component" }),
  ).toContainText(name);
  await studio.loaded();
}
const leave = async (studio: Studio, page: Page) => {
  await page.getByRole("button", { name: "Close component" }).click();
  await studio.loaded();
};
test("a text of a component becomes a property that each use can set", async ({
  studio,
  page,
}) => {
  // On a screen there is no component to give it to.
  await studio.click(studio.screen().getByText("First"), { button: "right" });
  await expect(
    page.getByRole("menuitem", { name: "Create component…" }),
  ).toBeVisible();
  await expect(
    page.getByRole("menuitem", { name: "Make a property…" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  await edit(studio, "Members only", "Note");
  await studio.click(studio.screen().getByText("Members only"));
  await studio.button("Make a property…").click();
  await expect(dialog(page)).toContainText("Members only");
  await expect(
    dialog(page).getByRole("radio", { name: "Text", exact: true }),
  ).toBeChecked();
  await expect(dialog(page).getByLabel("Name")).toHaveValue("text");
  await expect(dialog(page).getByLabel("Name")).toBeFocused();
  for (const [name, problem] of [
    ["Hint", "Choose another name, such as hint."],
    ["class", "class is a word of the language."],
    ["style", "The name style is for how an element looks"],
    ["className", "Choose another name, such as look."],
    ["key", "React keeps the name key for itself."],
    ["children", "The name children is for what is inside"],
  ]) {
    await dialog(page).getByLabel("Name").fill(name);
    await expect(dialog(page).getByRole("alert")).toContainText(problem);
  }
  // What the component has already is refused, and nothing changes.
  await dialog(page).getByLabel("Name").fill("title");
  await submit(page);
  await expect(dialog(page).getByRole("alert")).toContainText(
    "This component has title already. Choose another name, such as title2.",
  );
  expect(studio.read()).toBe(source);
  await dialog(page).getByLabel("Name").fill("hint");
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toHaveCount(0);
  const now = `import { Stack, Text } from "@lesomnus/nox";
import { Offer } from "./offer";

function Note({
  title,
  hint = "Members only",
}: {
  title: string;
  hint?: string;
}) {`;
  const made = source
    .replace(/^[\s\S]*?\) \{/, now)
    .replace(">Members only<", ">{hint}<");
  await studio.saved(made);
  await expect(studio.screen().getByText("Members only")).toBeVisible();

  // Every use still shows it, and one gets its own.
  await leave(studio, page);
  await expect(studio.screen().getByText("Members only")).toHaveCount(2);
  await studio.click(studio.screen().getByText("Second"));
  await page.getByRole("textbox", { name: "hint" }).fill("Everyone");
  await page.keyboard.press("Enter");
  await studio.saved(
    made.replace('title="Second"', 'title="Second" hint="Everyone"'),
  );
  await expect(studio.screen().getByText("Members only")).toHaveCount(1);
  await expect(studio.screen().getByText("Everyone")).toHaveCount(1);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+z");
  await studio.saved(made);
  await page.keyboard.press("Control+z");
  await studio.saved(source);
});

// Nothing here has read the types of the app, as in the moment after a change.
test("a look becomes a property with the same choices at once", async ({
  studio,
  page,
}) => {
  await edit(studio, "First", "Note");
  await studio.click(studio.screen().getByText("First", { exact: true }));
  await studio.button("Make a property…").click();
  await dialog(page).getByRole("radio", { name: "Weight" }).check();
  await dialog(page).getByLabel("Name").fill("look");
  await submit(page);
  await expect(dialog(page)).toHaveCount(0);
  await expect
    .poll(studio.read)
    .toContain('look?: React.ComponentProps<typeof Text>["weight"];');
  await leave(studio, page);
  await studio.click(studio.screen().getByText("Second"));
  const look = page.getByRole("combobox", { name: "Look", exact: true });
  await expect(look).toHaveText("bold");
  await studio.choose("look", "semibold");
  await expect
    .poll(studio.read)
    .toContain('<Note title="Second" look="semibold" />');
});

test("what is inside of an element becomes the content of the component", async ({
  studio,
  page,
}) => {
  await edit(studio, "Members only", "Note");
  await studio.selectLayer(3);
  await page.keyboard.press("Control+/");
  await page
    .getByRole("combobox", { name: "Find an action" })
    .fill("make a property");
  await page.keyboard.press("Enter");
  await dialog(page).getByRole("radio", { name: "What is inside" }).check();
  await expect(dialog(page).getByLabel("Name")).toHaveValue("children");
  await expect(dialog(page).getByLabel("Name")).not.toBeEditable();
  await submit(page);
  await expect(dialog(page)).toHaveCount(0);
  await studio.saved(
    source
      .replace(
        "function Note({ title }: { title: string }) {",
        `function Note({
  title,
  children = <Text>Nothing yet</Text>,
}: {
  title: string;
  children?: React.ReactNode;
}) {`,
      )
      .replace(
        /<Stack gap=\{2\}>[\s\S]*?<\/Stack>/,
        "<Stack gap={2}>{children}</Stack>",
      ),
  );
  await expect(studio.screen().getByText("Nothing yet")).toBeVisible();
  // There is one place for it only.
  await studio.selectLayer(0);
  await studio.button("Make a property…").click();
  await expect(
    dialog(page).getByRole("radio", { name: "What is inside" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await leave(studio, page);
  await expect(studio.screen().getByText("Nothing yet")).toHaveCount(2);
});

test.describe("with the types of the app", () => {
  test.use({ types: true });

  test("a look and the content of a component in another file are set by its use", async ({
    studio,
    page,
  }) => {
    const other = studio.file.replace("profile.tsx", "offer.tsx");
    const read = () => readFileSync(other, "utf8");
    await edit(studio, "Buy", "Offer");
    await studio.click(studio.screen().getByText("Buy"), { button: "right" });
    await page.getByRole("menuitem", { name: "Make a property…" }).click();
    await dialog(page).getByRole("radio", { name: "Variant" }).check();
    await expect(dialog(page).getByLabel("Name")).toHaveValue("variant");
    await submit(page);
    await expect(dialog(page)).toHaveCount(0);
    const first = offer
      .replace(
        "Offer()",
        `Offer({
  variant = "solid",
}: {
  variant?: React.ComponentProps<typeof Button>["variant"];
})`,
      )
      .replace('variant="solid">', "variant={variant}>");
    await expect.poll(read).toBe(first);
    await studio.click(studio.screen().getByText("Buy"));
    await studio.button("Make a property…").click();
    await dialog(page).getByRole("radio", { name: "What is inside" }).check();
    await submit(page);
    await expect(dialog(page)).toHaveCount(0);
    const second = first
      .replace('"solid",\n}', '"solid",\n  children = "Buy",\n}')
      .replace(
        '["variant"];\n',
        '["variant"];\n  children?: React.ReactNode;\n',
      )
      .replace(/\n +Buy\n +/, "\n        {children}\n      ");
    await expect.poll(read).toBe(second);

    // Studio offers both on the screen, the way the button itself has them.
    await leave(studio, page);
    await expect(
      page.locator('[role="treeitem"][aria-selected="true"]'),
    ).toContainText("Offer");
    await expect(
      page.getByRole("combobox", { name: "Variant", exact: true }),
    ).toBeVisible({ timeout: 60_000 });
    await studio.choose("variant", "outline");
    let now = source.replace("<Offer />", '<Offer variant="outline" />');
    await studio.saved(now);
    await insertText(page);
    now = now.replace(
      '<Offer variant="outline" />',
      `<Offer variant="outline">
        <Text>Text</Text>
      </Offer>`,
    );
    await studio.saved(now);
    await expect(studio.screen().getByRole("button")).toHaveText("Text");
  });
});

/** Puts a text into the selection, or next to it if nothing goes in. */
async function insertText(page: Page) {
  await page.locator(".viewport").focus();
  await page.keyboard.press("/");
  const find = page.getByRole("combobox", { name: "Find a component" });
  await find.fill("text");
  await find.press("Enter");
}
/** The types of the app are never read here, so only the source can tell. */
test("content goes into a component as soon as it takes some", async ({
  studio,
  page,
}) => {
  const other = studio.file.replace("profile.tsx", "offer.tsx");
  await edit(studio, "Buy", "Offer");
  await studio.click(studio.screen().getByText("Buy"));
  await studio.button("Make a property…").click();
  await dialog(page).getByRole("radio", { name: "What is inside" }).check();
  await submit(page);
  await expect(dialog(page)).toHaveCount(0);
  await expect
    .poll(() => readFileSync(other, "utf8"))
    .toContain("children?: React.ReactNode");
  await leave(studio, page);
  await expect(
    page.locator('[role="treeitem"][aria-selected="true"]'),
  ).toContainText("Offer");
  await insertText(page);
  const inside = source.replace(
    "<Offer />",
    `<Offer>
        <Text>Text</Text>
      </Offer>`,
  );
  await studio.saved(inside);
  await expect(studio.screen().getByRole("button")).toHaveText("Text");
});

test("the open screen follows a component that changes in another program", async ({
  studio,
  page,
}) => {
  const other = studio.file.replace("profile.tsx", "offer.tsx");
  // From here on the edit server watches that file.
  await edit(studio, "Buy", "Offer");
  await leave(studio, page);
  const props = `{ tone = "calm", children }: { tone?: "calm" | "loud"; children?: React.ReactNode }`;
  writeFileSync(other, offer.replace("Offer()", `Offer(${props})`));
  const tone = page.getByRole("combobox", { name: "Tone", exact: true });
  await expect(tone).toHaveText("calm");
  await expect(
    page.getByRole("button", { name: "Insert into Offer", exact: true }),
  ).toBeVisible();
  // It takes less again.
  writeFileSync(other, offer);
  await expect(tone).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Insert into Offer", exact: true }),
  ).toHaveCount(0);
});

test.describe("a component whose source does not tell what it takes", () => {
  const typed = `import type { Props } from "./props";\n${offer.replace("Offer()", "Offer(props: Props)")}`;
  test.use({
    types: true,
    files: {
      "offer.tsx": typed,
      "props.ts": "export type Props = { tone?: string };\n",
    },
  });
  test("gets an insert once its types are read", async ({ studio, page }) => {
    await studio.click(studio.screen().getByText("Buy"));
    await expect(page.getByLabel("Tone", { exact: true })).toBeVisible({
      timeout: 60_000,
    });
    // The answer takes long enough to be worth a word.
    let answer = () => {};
    const seen = new Promise<void>((resolve) => (answer = resolve));
    await page.route("**/__nox/app/settled", async (route) => {
      const response = await route.fetch();
      await seen;
      await route.fulfill({ response });
    });
    writeFileSync(
      studio.file.replace("profile.tsx", "props.ts"),
      "export type Props = { tone?: string; children?: React.ReactNode };\n",
    );
    await insertText(page);
    await expect(page.locator(".studio-status")).toContainText(
      "Reading what Offer takes…",
    );
    answer();
    const inside = source.replace(
      "<Offer />",
      `<Offer>
        <Text>Text</Text>
      </Offer>`,
    );
    await studio.saved(inside);
    await expect(page.locator(".studio-status")).not.toContainText(
      "Reading what",
    );
  });
});

test.describe("what applies as long as a use says nothing", () => {
  const given = offer.replace(
    '<Button type="button" variant="solid">',
    '<Button type="button" disabled variant="solid">',
  );
  test.use({ types: true, files: { "offer.tsx": given } });
  test("is shown, and the first change is one", async ({ studio, page }) => {
    const file = studio.file.replace("profile.tsx", "offer.tsx");
    await edit(studio, "Buy", "Offer");
    for (const [field, name] of [
      ["Disabled", "off"],
      ["Variant", "look"],
    ]) {
      await studio.click(studio.screen().getByText("Buy"));
      await studio.button("Make a property…").click();
      await dialog(page).getByRole("radio", { name: field }).click();
      await dialog(page).getByLabel("Name").fill(name);
      await submit(page);
      await expect(dialog(page)).toHaveCount(0);
      await expect
        .poll(() => readFileSync(file, "utf8"))
        .toContain(`{${name}}`);
      await studio.loaded();
    }
    expect(readFileSync(file, "utf8")).toContain("off = true");
    expect(readFileSync(file, "utf8")).toContain('look = "solid"');
    await leave(studio, page);

    // The use that led here is selected again.
    await expect(
      page.locator('[role="treeitem"][aria-selected="true"]'),
    ).toContainText("Offer");
    const off = page.getByRole("checkbox", { name: "Off", exact: true });
    await expect(off).toBeChecked({ timeout: 60_000 });
    await expect(
      page.getByRole("combobox", { name: "Look", exact: true }),
    ).toHaveText("solid");
    await off.click();
    await expect.poll(studio.read).toContain("<Offer off={false} />");
    await expect(off).not.toBeChecked();
    await expect(
      studio.screen().getByRole("button", { name: "Buy" }),
    ).toBeEnabled();
    // Back at what applies anyway, which nothing has to say.
    await off.click();
    await expect.poll(studio.read).toContain("<Offer />");
    await expect(off).toBeChecked();
  });
});

test.describe("what applies because of ?? and ||", () => {
  const given = `import { Button, Text } from "@lesomnus/nox";

type Props = { label?: string; off?: boolean; look?: "solid" | "ghost"; note?: string };
export function Offer(props: Props) {
  const { note } = props;
  return (
    <>
      <Button type="button" disabled={props.off ?? true} variant={props.look || "solid"}>
        {props.label ?? "Buy"}
      </Button>
      <Text>{note ?? "Soon"}</Text>
    </>
  );
}
`;
  test.use({ types: true, files: { "offer.tsx": given } });
  test("is what a use without them shows", async ({ studio, page }) => {
    await studio.layers().filter({ hasText: "Offer" }).click();
    const off = page.getByRole("checkbox", { name: "Off", exact: true });
    await expect(off).toBeChecked({ timeout: 60_000 });
    await expect(
      page.getByRole("combobox", { name: "Look", exact: true }),
    ).toHaveText("solid");
    for (const [name, text] of [
      ["Label", "Buy"],
      ["Note", "Soon"],
    ])
      await expect(
        page.getByRole("textbox", { name, exact: true }),
      ).toHaveAttribute("placeholder", text);
    await off.click();
    await expect.poll(studio.read).toContain("<Offer off={false} />");
  });
});

test("says why a use of a component has nothing to make a property of", async ({
  studio,
  page,
}) => {
  const search = async (text: string) => {
    await studio.click(
      studio.screen().getByText(text, { exact: true }).first(),
    );
    await page.keyboard.press("Control+/");
    await page
      .getByRole("combobox", { name: "Find an action" })
      .fill("make a property");
    return page.getByRole("option", { name: "Make a property…" });
  };
  const item = await search("First");
  await expect(item).toHaveAttribute("aria-disabled", "true");
  await expect(item).toContainText("Open Note first");
  await page.keyboard.press("Enter");
  // The list stays, and says it below as well.
  await expect(page.locator(".quick-hint")).toContainText("Open Note first");
  await page.keyboard.press("Escape");

  // A layer that has nothing of its own set.
  await edit(studio, "First", "Note");
  await studio.click(studio.screen().getByText("First", { exact: true }));
  await expect(await search("First")).toBeVisible();
});
