import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { expect, test, type Studio } from "./studio";

const source = `import { Button, Stack, Text } from "@lesomnus/nox";
import type { ReactNode } from "react";
import { Price } from "./price";
function Card({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Stack gap={4} padding={16} background="#232427">
      <Text weight="bold">{title}</Text>
      <Text>Member</Text>
      {children}
    </Stack>
  );
}
function Once() {
  return <Text id="note">Only here</Text>;
}
export default function Screen() {
  return (
    <Stack padding={20} gap={12} width={360}>
      <Card title="First">
        <Button type="button">Invite</Button>
      </Card>
      <Card title="Second" />
      <Once />
      <Price amount={12} />
    </Stack>
  );
}
`;
const price = `import { Stack, Text } from "@lesomnus/nox";
export function Price({ amount }: { amount: number }) {
  return (
    <Stack direction="row" gap={4}>
      <Text>Price</Text>
      <Text>{amount}</Text>
    </Stack>
  );
}
`;
test.use({ source, files: { "price.tsx": price } });

test("an instance is one unit on a screen", async ({ studio, page }) => {
  // The screen comes first, and nothing of the components has a row.
  await expect(studio.layers()).toHaveCount(6);
  await expect(studio.layers().first()).toHaveAttribute("aria-level", "1");
  await expect(studio.layers().filter({ hasText: "Member" })).toHaveCount(0);
  const chosen = page.locator('[role="treeitem"][aria-selected="true"]');
  for (const [text, name] of [
    ["Member", "Card"],
    ["Only here", "Once"],
    ["Price", "Price"],
  ]) {
    const inside = studio.screen().getByText(text, { exact: true }).first();
    // Neither a click, a double click nor one with Ctrl gets inside.
    await studio.click(inside);
    await expect(chosen).toContainText(name);
    await studio.click(inside, { clickCount: 2 });
    await expect(chosen).toContainText(name);
    // Only the text of a property can be typed there. For another one, Studio leads to its field.
    const title = page.getByRole("textbox", { name: "Title", exact: true });
    if (name === "Card") await expect(title).toBeFocused();
    await expect(page.locator(".text-editor")).toHaveCount(0);
    await studio.click(inside, { modifiers: ["ControlOrMeta"] });
    await expect(chosen).toContainText(name);
    await expect(chosen).toHaveCount(1);
  }
  expect(studio.read()).toBe(source);
});

test("what the screen passes in stays its own", async ({ studio, page }) => {
  const invite = studio.screen().getByText("Invite");
  await studio.click(invite, { modifiers: ["ControlOrMeta"] });
  await studio.click(invite, { clickCount: 2 });
  await page.locator(".text-editor").fill("Ask");
  await page.keyboard.press("Enter");
  let now = source.replace("Invite", "Ask");
  await studio.saved(now);
  await studio.click(studio.screen().getByText("Second"));
  await page.getByRole("textbox", { name: "title" }).fill("Last");
  await page.keyboard.press("Enter");
  now = now.replace("Second", "Last");
  await studio.saved(now);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Delete");
  await studio.saved(now.replace('      <Card title="Last" />\n', ""));
});

test("the keys for siblings, copies and the way in and out stay outside of an instance", async ({
  studio,
  page,
}) => {
  const chosen = page.locator('[role="treeitem"][aria-selected="true"]');
  const focus = () => page.locator(".viewport").focus();
  await studio.click(studio.screen().getByText("Only here"));
  await focus();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(chosen).toHaveCount(4);
  await expect(chosen).toHaveText([/Card/, /Card/, /Once/, /Price/]);

  // What is copied is the use, not what the component is made of.
  await studio.click(studio.screen().getByText("Second"));
  await focus();
  await page.keyboard.press("ControlOrMeta+c");
  await page.keyboard.press("ControlOrMeta+v");
  const use = '      <Card title="Second" />\n';
  const now = source.replace(use, use + use);
  await studio.saved(now);
  await expect(chosen).toHaveText(/Card/);

  // Inside, all of it is about the open component.
  await edit(studio, "Second");
  await expect(path(page)).toContainText("Card");
  await studio.click(studio.screen().getByText("Member"));
  await focus();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(chosen).toHaveText([/Text/, /Member/]);
  await page.keyboard.press("ControlOrMeta+v");
  await expect(page.getByText("Card cannot be inside itself.")).toBeVisible();
  await studio.click(studio.screen().getByText("Member"));
  await focus();
  await page.keyboard.press("Shift+Enter");
  await expect(chosen).toHaveText(/Stack/);
  await page.keyboard.press("Escape");
  await expect(path(page)).toHaveCount(0);
  expect(studio.read()).toBe(now);
});

const path = (page: Page) =>
  page.getByRole("navigation", { name: "Open component" });
/** Selects an instance by a text in it and opens its component with the button in Properties. */
async function edit(studio: Studio, text: string) {
  await studio.click(studio.screen().getByText(text, { exact: true }).first());
  await studio.button("Edit component").click();
  await studio.loaded();
}

test("a component of the file opens by itself, with what its use gets", async ({
  studio,
  page,
}) => {
  await edit(studio, "Second");
  await expect(path(page)).toContainText("profileCard");
  await expect(path(page)).toContainText("Used in 2 places");
  // Only the component is there, and its elements are layers like those of a screen.
  await expect(studio.screen().getByText("Second")).toHaveCount(1);
  await expect(studio.screen().getByText("First")).toHaveCount(0);
  await expect(studio.layers()).toHaveCount(3);
  await studio.click(studio.screen().getByText("Member"));
  // Nobody has to agree to anything any more.
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("Guest");
  await page.keyboard.press("Enter");
  let now = source.replace("Member", "Guest");
  await studio.saved(now);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await studio.selectLayer(0);
  await studio.field("gap").fill("8");
  await studio.field("gap").press("Enter");
  now = now.replace("gap={4} padding={16}", "gap={8} padding={16}");
  await studio.saved(now);

  // Escape leads out of the layers and then back to the screen, with the instance selected.
  await studio.selectLayer(1);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Escape");
  await expect(studio.layers().first()).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.keyboard.press("Escape");
  await expect(path(page)).toHaveCount(0);
  await studio.loaded();
  await expect(studio.screen().getByText("Guest")).toHaveCount(2);
  await expect(
    page.locator('[role="treeitem"][aria-selected="true"]'),
  ).toContainText("Card");
  // The history is that of the file.
  await page.keyboard.press("Control+z");
  await studio.saved(now.replace("gap={8} padding", "gap={4} padding"));
  await page.keyboard.press("Control+z");
  await studio.saved(source);
});

test("Escape leaves a component wherever the keyboard is", async ({
  studio,
  page,
}) => {
  const chosen = page.locator('[role="treeitem"][aria-selected="true"]');
  for (const focus of [
    // A row of Layers has the keyboard after a click.
    async () => {},
    () => studio.button("Close component").focus(),
  ]) {
    await edit(studio, "Second");
    await studio.selectLayer(1);
    await focus();
    await page.keyboard.press("Escape");
    await expect(chosen).toHaveText(/Stack/);
    await page.keyboard.press("Escape");
    await expect(path(page)).toHaveCount(0);
    await studio.loaded();
    await expect(chosen).toContainText("Card");
  }
  // On a screen it ends with nothing selected.
  await studio.selectLayer(2);
  for (const name of [/Card/, /Stack/]) {
    await page.keyboard.press("Escape");
    await expect(chosen).toHaveText(name);
  }
  await page.keyboard.press("Escape");
  await expect(chosen).toHaveCount(0);
});

test("a component goes on with elements and functions of its use", async ({
  studio,
  page,
}) => {
  await edit(studio, "First");
  await expect(studio.screen().getByText("Invite")).toBeVisible();
  // They belong to the screen, so they are not selected here.
  await studio.click(studio.screen().getByText("Invite"), {
    modifiers: ["ControlOrMeta"],
  });
  await expect(
    page.locator('[role="treeitem"][aria-selected="true"]'),
  ).toContainText("Stack");
  // After a reload it is still open, with something in the place of what only the app has.
  await page.reload();
  await expect(path(page)).toContainText("Card", { timeout: 20_000 });
  await studio.loaded();
  await expect(studio.screen().getByText("First")).toBeVisible();
  await expect(studio.screen().getByText("children")).toBeVisible();
  await page.getByRole("button", { name: "Close component" }).click();
  await studio.loaded();
  await expect(studio.screen().getByText("Second")).toBeVisible();
  await expect(studio.layers()).toHaveCount(6);
});

test("a component of another file opens in that file", async ({
  studio,
  page,
}) => {
  const other = studio.file.replace("profile.tsx", "price.tsx");
  const read = () => readFileSync(other, "utf8");
  await studio.click(studio.screen().getByText("Price"), { button: "right" });
  await page.getByRole("menuitem", { name: "Edit component" }).click();
  await expect(path(page)).toContainText("Price");
  await studio.loaded();
  await expect(studio.screen().getByText("12")).toBeVisible();
  await expect(path(page)).toContainText("Used in 1 place");
  await expect(studio.layers()).toHaveCount(3);
  // It is a part of the screen and none of its own.
  const screens = page.getByRole("region", { name: "Screens" });
  await expect(screens.getByRole("listitem")).toHaveCount(1);
  await studio.selectLayer(0);
  await studio.field("gap").fill("6");
  await studio.field("gap").press("Enter");
  await expect.poll(read).toBe(price.replace("gap={4}", "gap={6}"));
  await page.keyboard.press("Control+z");
  await expect.poll(read).toBe(price);
  expect(studio.read()).toBe(source);
  // The screen in the list is one click away.
  await screens.getByRole("button", { name: "profile" }).click();
  await expect(path(page)).toHaveCount(0);
  await studio.loaded();
  await expect(studio.screen().getByText("Second")).toBeVisible();
});

test("Enter and the command finder open a component", async ({
  studio,
  page,
}) => {
  await studio.click(studio.screen().getByText("Only here"));
  await page.locator(".viewport").focus();
  await page.keyboard.press("Enter");
  await expect(path(page)).toContainText("Once");
  await studio.loaded();
  await expect(studio.screen().getByText("Member")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(path(page)).toHaveCount(0);
  await studio.loaded();
  await studio.click(studio.screen().getByText("Only here"));
  await page.keyboard.press("Control+/");
  await page
    .getByRole("combobox", { name: "Find an action" })
    .fill("edit component");
  await page.keyboard.press("Enter");
  await expect(path(page)).toContainText("Once");
});

test.describe("components in components", () => {
  test.use({
    source: `import { Box, Stack, Text } from "@lesomnus/nox";
function Badge({ text }: { text: string }) {
  return <Text weight="bold">{text}</Text>;
}
function Row({ name, pick }: { name: string; pick: (name: string) => string }) {
  return (
    <Stack direction="row" gap={8}>
      <Badge text={pick(name)} />
      <Text>Row</Text>
    </Stack>
  );
}
export default function Screen() {
  const Local = () => <Text>Local</Text>;
  return (
    <Stack padding={20} gap={12}>
      <Row name="ada" pick={(name) => name.toUpperCase()} />
      <Box padding={8}>
        <Local />
      </Box>
    </Stack>
  );
}
`,
  });
  test("open one after the other, and the path leads back", async ({
    studio,
    page,
  }) => {
    await edit(studio, "Row");
    // The function of the screen is the real one.
    await edit(studio, "ADA");
    await expect(path(page).getByRole("listitem")).toHaveText([
      "profile",
      "Row",
      "Badge",
    ]);
    await expect(studio.screen().getByText("ADA")).toBeVisible();
    await expect(studio.screen().getByText("Row")).toHaveCount(0);
    await path(page).getByRole("button", { name: "Row" }).click();
    await studio.loaded();
    await expect(path(page).getByRole("listitem")).toHaveCount(2);
    await expect(studio.screen().getByText("ADA")).toBeVisible();
    await path(page).getByRole("button", { name: "profile" }).click();
    await studio.loaded();
    await expect(studio.screen().getByText("Local")).toBeVisible();
  });
  test("one that is declared in another one is edited where that is", async ({
    studio,
    page,
  }) => {
    const before = studio.read();
    await studio.click(studio.screen().getByText("Local"), {
      modifiers: ["ControlOrMeta"],
    });
    await studio.button("Edit component").click();
    await expect(path(page)).toContainText("Local");
    // It needs the code around it, so the rest is there and cannot be selected.
    await expect(studio.screen().getByText("ADA")).toBeVisible();
    await expect(studio.layers()).toHaveCount(1);
    await studio.click(studio.screen().getByText("ADA"));
    await expect(studio.selection()).toHaveCount(0);
    await studio.click(studio.screen().getByText("Local"));
    await page.getByRole("textbox", { name: "Text", exact: true }).fill("Near");
    await page.keyboard.press("Enter");
    await studio.saved(before.replace(">Local<", ">Near<"));
    await page.getByRole("button", { name: "Close component" }).click();
    await expect(studio.layers()).toHaveCount(4);
  });
  test("every window has its own", async ({ studio, page }) => {
    const other = await studio.another();
    try {
      await edit(studio, "Row");
      await expect(path(other.page)).toHaveCount(0);
      await expect(other.layers()).toHaveCount(4);
      const before = studio.read();
      // What changes in the component is on the screen of the other window at once.
      await studio.click(studio.screen().getByText("Row"));
      const text = page.getByRole("textbox", { name: "Text", exact: true });
      await text.fill("Line");
      await text.press("Enter");
      await studio.saved(before.replace(">Row<", ">Line<"));
      await expect(other.screen().getByText("Line")).toBeVisible();
      await expect(path(page)).toContainText("Row");
    } finally {
      await other.page.context().close();
    }
  });
  test("preview states give a component other properties", async ({
    studio,
    page,
  }) => {
    await edit(studio, "Row");
    await studio.button("Add a preview state…").click();
    await page
      .getByRole("textbox", { name: "Props as JSON" })
      .fill('{ "name": "ben" }');
    await studio.button("Apply").click();
    await expect(studio.screen().getByText("BEN")).toBeVisible();
    await page.keyboard.press("Escape");
    await studio.loaded();
    await expect(studio.screen().getByText("ADA")).toBeVisible();
  });
});

test("keys are about the screen that is on its way, also if that takes a while", async ({
  studio,
  page,
}) => {
  const box = page.getByRole("region", { name: "Component", exact: true });
  await studio.selectLayer(5);
  await expect(box).toContainText("Price");
  const without = source.replace("      <Price amount={12} />\n", "");
  await page.route(/__nox\/(screens|component)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  await page.locator(".viewport").focus();
  const place = page.getByRole("navigation", { name: "Open component" });

  // Nothing is selected in the component that comes, so there is nothing to delete.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
  await expect(place).toContainText("Price");
  expect(studio.read()).toBe(source);
  expect(readFileSync(studio.file.replace("profile", "price"), "utf8")).toBe(
    price,
  );

  // Back on the screen, the instance is selected again.
  await studio.loaded();
  await studio.selectLayer(1);
  await place.getByRole("button", { name: "Close component" }).click();
  await page.locator(".viewport").focus();
  await page.keyboard.press("Delete");
  await studio.saved(without);
  expect(readFileSync(studio.file.replace("profile", "price"), "utf8")).toBe(
    price,
  );

  // Undo is for the screen as well, and not for the file of the component.
  await page.keyboard.press("Control+z");
  await studio.saved(source);
  await studio.selectLayer(5);
  await page.keyboard.press("Control+/");
  await page
    .getByRole("combobox", { name: "Find an action" })
    .fill("edit comp");
  await page.keyboard.press("Enter");
  await expect(place).toContainText("Price");
  await studio.loaded();
  await place.getByRole("button", { name: "Close component" }).click();
  await page.keyboard.press("Control+Shift+z");
  await studio.saved(without);
});

test("a click while the canvas goes back selects what is there then", async ({
  studio,
  page,
}) => {
  const place = page.getByRole("navigation", { name: "Open component" });
  const chosen = page.locator('[role="treeitem"][aria-selected="true"]');
  const button = page.getByRole("button", { name: "Close component" });
  const at = await studio.center(studio.screen().getByText("Only here"));
  const click = () => page.mouse.click(at.x, at.y);
  for (const wait of [
    () => Promise.resolve(),
    () => expect(place).toHaveCount(0),
  ]) {
    await click();
    await expect(chosen).toContainText("Once");
    await studio.button("Edit component").click();
    await expect(place).toContainText("Once");
    await studio.loaded();
    await button.click();
    await wait();
    await click();
    await expect(place).toHaveCount(0);
    await studio.loaded();
    await expect(chosen).toContainText("Once");
    // Nothing that comes later takes it away.
    await page.mouse.move(0, 0);
    await expect(chosen).toHaveCount(1);
  }
});

test("the outermost element of a component says what can be done", async ({
  studio,
  page,
}) => {
  const path = studio.file.replace("profile", "price");
  await studio.selectLayer(5);
  await studio.button("Edit component").click();
  await expect(
    page.getByRole("navigation", { name: "Open component" }),
  ).toContainText("Price");
  await studio.loaded();
  await studio.selectLayer(0);
  await page.keyboard.press("Control+d");
  await expect(page.getByRole("status")).toContainText(
    "This is all that Price shows, so it stays where it is.",
  );
  expect(readFileSync(path, "utf8")).toBe(price);
  await page.getByRole("button", { name: "Wrap in a Stack" }).click();
  await expect(studio.layers()).toHaveCount(4);
  await expect(page.getByRole("status")).toHaveText("");
  await studio.selectLayer(1);
  await page.keyboard.press("Control+d");
  await expect(studio.layers()).toHaveCount(7);
});

test.describe("an element that code passes as a property", () => {
  test.use({
    source: `import { Comment, Stack, Text } from "@lesomnus/nox";
export default function Screen({ isNew = true }) {
  return (
    <Stack padding={20}>
      <Comment author="Kim" actions={isNew ? <Text>New</Text> : undefined}>
        Hello
      </Comment>
    </Stack>
  );
}
`,
    files: {},
  });
  test("leads to the layer that it belongs to", async ({ studio, page }) => {
    const row = studio.layers().filter({ hasText: "New" });
    await row.click();
    await page.keyboard.press("Control+d");
    await page.getByRole("button", { name: "Select Comment" }).click();
    await expect(
      page.locator('[role="treeitem"][aria-selected="true"]'),
    ).toContainText("Comment");
  });
});
