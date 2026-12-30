import type { Page } from "@playwright/test";
import { expect, slowEvents, test, type Studio } from "./studio";

const source = `import { Box, Stack, Switch, Text } from "@lesomnus/nox";
import styles from "./card.module.css";

export default function Board() {
  return (
    <Stack gap={24} padding={8} width={300}>
      <Text>Alpha</Text>
      <Box padding={16} background="surface">
        <Text>Delta</Text>
      </Box>
      <Switch label="City" checked={false} onChange={() => {}} />
      <main className={styles.card}>Paper</main>
    </Stack>
  );
}
`;
const sheet = ".card {\n  padding: 12px;\n}\n";
test.use({ source, files: { "card.module.css": sheet } });
// n0 is the Stack, n1 a Text, n2 the Box with n3, n4 the Switch and n5 the main.

const editor = (page: Page, name: string | RegExp) =>
  page.getByRole("textbox", { name, exact: true });
const canvas = (page: Page) => page.getByRole("region", { name: "Canvas" });
/** Holds Space and drags over the empty part of the canvas. Tells how far the view moved. */
async function pan({ page, ...studio }: Studio, by: number) {
  const place = () =>
    page.locator(".world").evaluate((node) => {
      return new DOMMatrix(getComputedStyle(node).transform).f;
    });
  const before = await place();
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + box.height - 60);
  await page.mouse.move(box.x + 40, box.y + box.height - 70);
  await page.keyboard.down("Space");
  // The key repeats while it is held.
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(box.x + 40, box.y + box.height - 70 - by, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  void studio;
  return before - (await place());
}

test("Enter saves a field and leads back to the canvas, so that Space pans", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  const gap = studio.field("gap");
  await gap.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("10");
  await page.keyboard.press("Enter");
  await expect(canvas(page)).toBeFocused();
  let now = source.replace("gap={24}", "gap={10}");
  await studio.saved(now);
  expect(await pan(studio, 80)).toBeCloseTo(80, 0);
  await studio.saved(now);
  await expect(gap).toHaveValue("10");

  // A number that is not saved yet is saved first.
  const padding = studio.field("padding");
  await padding.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("48");
  expect(await pan(studio, 40)).toBeCloseTo(40, 0);
  now = now.replace("padding={8}", "padding={48}");
  await studio.saved(now);
  await expect(canvas(page)).toBeFocused();

  // One that was only clicked stays as it is.
  await gap.click();
  expect(await pan(studio, 40)).toBeCloseTo(40, 0);
  await studio.saved(now);
});

test("Tab goes to the next field, and what is refused stays", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  const width = studio.field("width");
  await width.fill("wide");
  await width.press("Enter");
  await expect(width).toBeFocused();
  await expect(width).toHaveValue("wide");
  await expect(page.getByRole("alert")).toContainText("“wide” is not");
  await width.fill("320");
  await width.press("Tab");
  await studio.saved(source.replace("width={300}", "width={320}"));
  await expect(canvas(page)).not.toBeFocused();
  await expect(page.locator(".inspector :focus")).toHaveCount(1);
});

test("leaving an empty field keeps the value, and Enter clears it", async ({
  studio,
  page,
}) => {
  const elsewhere = () => page.locator(".inspector-title").click();
  const status = page.locator(".studio-status > p[role=status]");
  const fields: [number, () => ReturnType<Page["locator"]>, string][] = [
    [0, () => studio.field("gap"), "24"],
    [2, () => editor(page, "Background"), "surface"],
    [1, () => editor(page, "Text"), "Alpha"],
    [4, () => editor(page, "Label"), "City"],
    [5, () => editor(page, "padding of .card"), "12px"],
  ];
  for (const [layer, field, value] of fields) {
    await studio.selectLayer(layer);
    for (const text of ["", " "]) {
      await field().fill(text);
      await field().evaluate((node) => (node as HTMLElement).blur());
      await expect(field()).toHaveValue(value);
      await expect(status).toContainText("An empty field keeps its value");
      await elsewhere();
    }
  }
  await studio.saved(source);
  expect(await pan(studio, 10)).toBeCloseTo(10, 0);

  await studio.selectLayer(0);
  await studio.field("gap").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  let now = source.replace("gap={24} ", "");
  await studio.saved(now);
  await studio.selectLayer(2);
  await editor(page, "Background").fill("");
  await editor(page, "Background").press("Enter");
  now = now.replace(' background="surface"', "");
  await studio.saved(now);
  await expect(canvas(page)).toBeFocused();
});

test("Enter leads to the canvas from every kind of field", async ({
  studio,
  page,
}) => {
  const fields: [number, () => ReturnType<Page["locator"]>, string][] = [
    [0, () => studio.field("width"), "310"],
    [2, () => editor(page, "Background"), "brand"],
    [1, () => editor(page, "Text"), "Beta"],
    [4, () => editor(page, "Label"), "Town"],
    [5, () => editor(page, "padding of .card"), "14px"],
  ];
  for (const [layer, field, value] of fields) {
    await studio.selectLayer(layer);
    await field().fill(value);
    await field().press("Enter");
    await expect(canvas(page)).toBeFocused();
    await expect(field()).toHaveValue(value);
  }
  await studio.saved(
    source
      .replace("width={300}", "width={310}")
      .replace('"surface"', '"brand"')
      .replace("Alpha", "Beta")
      .replace("City", "Town"),
  );
});

test("Enter right after an insert is about the new layer", async ({
  studio,
  page,
}) => {
  // The page hears of the insert long after the key.
  await slowEvents(page, 700);
  await page.reload();
  await studio.loaded();
  await studio.selectLayer(1);
  await canvas(page).focus();
  await page.keyboard.press("/");
  await page.getByRole("combobox", { name: "Find a component" }).fill("title");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(canvas(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".text-editor")).toBeFocused();
  await expect(page.locator(".text-editor")).not.toHaveValue("Alpha");
  await expect(studio.layers()).toHaveCount(7);
});

test("the button that opened a dialog is not pressed again by the next Enter", async ({
  studio,
  page,
}) => {
  const dialog = page.getByRole("dialog");
  const add = page.getByRole("button", { name: "New screen" }).first();
  await add.click();
  const name = dialog.getByRole("textbox", { name: "Name" });
  await name.fill("another");
  await name.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(studio.layers()).toHaveCount(1);
  await expect(canvas(page)).toBeFocused();
  await page.keyboard.press("/");
  await page.getByRole("combobox", { name: "Find a component" }).fill("title");
  await page.keyboard.press("Enter");
  await expect(studio.layers()).toHaveCount(2);
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.locator(".text-editor")).toBeFocused();
  await expect(dialog).toHaveCount(0);
});

test("Escape leads from a dialog to what opened it, and from a menu to the canvas", async ({
  studio,
  page,
}) => {
  await studio.resize(1500, 800);
  await studio.selectLayer(0);
  const popups = page.locator("dialog,[role=menu],.setting-menu");
  const dialogs = [
    page.getByRole("button", { name: "New screen" }).first(),
    page.getByRole("button", { name: "Insert", exact: true }),
    page.getByRole("button", { name: "Quick actions" }),
    page.getByRole("button", { name: "Keyboard shortcuts" }),
  ];
  for (const opener of dialogs) {
    await opener.click();
    await expect(popups.first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(popups).toHaveCount(0);
    await expect(opener).toBeFocused();
    // Also after a click, because the keyboard goes on from there.
    expect(await opener.evaluate((e) => e.matches(":focus-visible"))).toBe(
      true,
    );
  }
  const openers = [
    page.getByRole("button", { name: /^Zoom \d+%/ }),
    page.getByRole("button", { name: "Layer actions" }),
    page.getByRole("button", { name: "Change component" }),
    page.getByRole("combobox", { name: "gap unit" }),
    page.getByRole("combobox", { name: "Screen", exact: true }),
  ];
  for (const opener of openers) {
    await opener.click();
    await expect(popups.first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(popups).toHaveCount(0);
    await expect(canvas(page)).toBeFocused();
  }
  // Nobody who walks through the page with the keyboard loses their place in it.
  const menu = page.getByRole("button", { name: "Layer actions" });
  await menu.focus();
  await page.keyboard.press("Enter");
  await expect(popups.first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popups).toHaveCount(0);
  await expect(menu).toBeFocused();
  // So does a layer with its own menu.
  const layer = studio.layers().nth(1);
  await layer.click({ button: "right" });
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popups).toHaveCount(0);
  await expect(layer).toBeFocused();
  // A text field keeps the keyboard.
  const search = page.getByRole("searchbox").or(editor(page, /^Search/));
  await search.first().focus();
  await page.keyboard.press("Control+/");
  await expect(popups.first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search.first()).toBeFocused();
});
