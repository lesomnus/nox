import type { Locator, Page } from "@playwright/test";
import { board } from "./board";
import { expect, test, type Studio } from "./studio";

test.use({ source: board() });
test.describe.configure({ timeout: 120_000 });

const nameField = (page: Page) =>
  page.getByRole("textbox", { name: "Layer name" });

test("a layer is renamed from its whole row, the canvas and the menu", async ({
  studio,
  page,
}) => {
  const name = nameField(page);
  // On the empty part of the row.
  const row = studio.layers().nth(5);
  const { width, height } = (await row.boundingBox())!;
  await row.dblclick({ position: { x: width - 40, y: height / 2 } });
  await expect(name).toBeFocused();
  await page.keyboard.type("Profile card");
  await page.keyboard.press("Enter");
  await expect(row).toContainText("Profile card");
  await expect(page.locator(".studio")).toHaveAttribute("data-mode", "design");
  await expect(page.locator(".code-panel")).toHaveCount(0);
  await studio.saved(
    board().replace("{16}", '{16} data-nox-name="Profile card"'),
  );

  // The canvas has the focus, before and after.
  const canvas = page.locator(".viewport");
  for (const [key, text] of [
    ["F2", "First"],
    ["Control+r", "Second"],
  ]) {
    const box = await studio.box(studio.node(5));
    await page.mouse.click(box.x + box.width - 4, box.y + box.height - 8);
    await expect(row).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press(key);
    await expect(name).toBeFocused();
    await name.fill(text);
    await name.press("Enter");
    await expect(row).toContainText(text);
    await expect(canvas).toBeFocused();
  }

  // Also while something else is in the place of Layers.
  await page.getByRole("tab", { name: "Components" }).click();
  await canvas.focus();
  await page.keyboard.press("F2");
  await expect(name).toHaveValue("Second");
  await name.press("Escape");

  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await expect(name).toBeFocused();
  await name.fill("Third");
  await name.press("Enter");
  await expect(row).toContainText("Third");
});

for (const height of [640, 420])
  test(`the menu fits into a window of ${height} px`, async ({
    studio,
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height });
    // A container has the longest menu.
    await studio.layers().nth(5).click({ button: "right" });
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    const box = (await menu.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    const last = page.getByRole("menuitem", { name: "Go to source line" });
    await last.scrollIntoViewIfNeeded();
    const item = (await last.boundingBox())!;
    expect(item.y).toBeGreaterThanOrEqual(box.y);
    expect(item.y + item.height).toBeLessThanOrEqual(box.y + box.height + 1);
  });

test("a name is used wherever the layer is mentioned", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(5);
  await page.keyboard.press("F2");
  await nameField(page).fill("Card");
  await nameField(page).press("Enter");
  const named = board().replace("{16}", '{16} data-nox-name="Card"');
  await studio.saved(named);
  await studio.field("padding").fill("20");
  await studio.field("padding").press("Enter");
  await studio.saved(named.replace("{16}", "{20}"));
  await page.getByRole("button", { name: "History" }).click();
  const entries = page.locator(".history-summary");
  await expect(entries.first()).toHaveText("Set padding on Card");
  await expect(entries.nth(1)).toHaveText("Rename Box to Card");

  // Under the pointer, and while something is dragged into it.
  await studio.selectLayer(2);
  const card = await studio.box(studio.node(5));
  await page.mouse.move(card.x + card.width - 6, card.y + card.height - 6);
  await expect(page.locator(".hover .name-tag")).toHaveText("Card");
  const alpha = await studio.center(studio.node(2));
  await page.mouse.move(alpha.x, alpha.y);
  await page.mouse.down();
  await page.keyboard.down("Control");
  await page.mouse.move(card.x + 60, card.y + card.height / 2, { steps: 5 });
  await expect(page.locator(".drop-target .name-tag")).toHaveText(
    "Text → Card",
  );
  await page.keyboard.press("Escape");
  await page.keyboard.up("Control");
  await page.mouse.up();
});

/** What a shortcut would change. */
const looks = (page: Page) =>
  page.evaluate(() => ({
    mode: document.querySelector(".studio")?.getAttribute("data-mode"),
    bare: document.querySelector(".studio")?.getAttribute("data-bare"),
    docked: [...document.querySelectorAll(".docked button")].map((b) =>
      b.getAttribute("aria-pressed"),
    ),
    tool: document.querySelector(".viewport")?.getAttribute("data-tool"),
    rulers: document.querySelectorAll(".rulers").length,
    dialogs: document.querySelectorAll("dialog[open],[role=dialog]").length,
    rows: document.querySelectorAll("[role=treeitem]").length,
    selected: document
      .querySelector('[role=treeitem][aria-selected="true"]')
      ?.getAttribute("data-layer"),
  }));
const keys = [
  ..."abcdefghijklmnopqrstuvwxyz",
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  ..."0129/?![]-",
];
async function types(studio: Studio, field: Locator, filters = false) {
  const { page } = studio;
  await expect(field).toBeVisible();
  await field.focus();
  const before = await looks(page);
  const source = studio.read();
  // The page itself notes the key that takes the focus away. Asking after each one takes minutes
  // on a busy machine.
  await field.evaluate((node, last) => {
    node.dataset.lost = "";
    let key = "";
    const down = (e: KeyboardEvent) => (key = e.key);
    const blur = () => (node.dataset.lost += `${key} `);
    addEventListener("keydown", down, true);
    node.addEventListener("blur", blur);
    const up = (e: KeyboardEvent) => {
      if (e.key !== last) return;
      removeEventListener("keydown", down, true);
      removeEventListener("keyup", up, true);
      node.removeEventListener("blur", blur);
    };
    addEventListener("keyup", up, true);
  }, keys.at(-1)!);
  // Presses each key, like a person who types.
  await page.keyboard.type(keys.join(""));
  await expect(field).toBeFocused();
  await expect(field, "keys that took the focus").toHaveAttribute(
    "data-lost",
    "",
  );
  // A filter leaves out what does not match.
  if (filters) await field.fill("");
  await expect.poll(() => looks(page)).toEqual(before);
  expect(studio.read()).toBe(source);
}

test("no letter typed into any field is a shortcut", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(5);
  await page.keyboard.press("F2");
  await types(studio, nameField(page));
  await nameField(page).press("Escape");
  const search = page.getByRole("searchbox", { name: "Search layers" });
  await types(studio, search, true);

  await studio.selectLayer(5);
  const inspector = page.getByRole("region", { name: "Properties" });
  const fields = inspector.locator("input:not([type=checkbox], [type=radio])");
  const count = await fields.count();
  expect(count).toBeGreaterThan(5);
  for (let i = 0; i < count; i++) {
    await types(studio, fields.nth(i));
    await page.keyboard.press("Escape");
  }
  await studio.selectLayer(2);
  await types(studio, page.getByRole("textbox", { name: "content" }));
  await page.keyboard.press("Escape");

  const width = page.getByRole("spinbutton", { name: "Custom frame width" });
  await types(studio, width);
  await page.keyboard.press("Escape");

  for (const [key, name] of [
    ["/", "Find a component"],
    ["Control+Slash", "Find an action"],
    ["Control+o", "Find a file"],
  ]) {
    await page.locator(".viewport").focus();
    await page.keyboard.press(key);
    const find = page.getByRole("combobox", { name });
    await types(studio, find, true);
    await page.keyboard.press("Escape");
    // It keeps the keyboard until it has faded out.
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  }

  await page.getByRole("tab", { name: "Components" }).click();
  await types(
    studio,
    page.getByRole("searchbox", { name: "Search components" }),
    true,
  );
});

test("no letter typed into a text on the canvas is a shortcut", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Enter");
  await types(studio, page.locator(".text-editor"));
});

test.describe("with an assistant", () => {
  test.use({ agent: "scripted" });
  test("a request is only text, and names its layer", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(5);
    await page.keyboard.press("F2");
    await nameField(page).fill("Card");
    await nameField(page).press("Enter");
    await expect(studio.layers().nth(5)).toContainText("Card");
    await page.keyboard.press("Control+j");
    const request = page.getByRole("textbox", { name: /request/i }).first();
    await types(studio, request);
    const about = page.getByRole("group", { name: "About" });
    await expect(about).toContainText("Card");
    await request.fill("make it larger");
    await request.press("Enter");
    await expect(page.locator(".thread")).toContainText("Card in Board");
  });
});
