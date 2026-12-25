import { copyFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";
import { board } from "./board";
import { expect, profile, Studio, test } from "./studio";

test.describe.configure({ timeout: 120_000 });
const status = (studio: Studio) =>
  studio.page.locator(".studio-status").getByRole("status");

test("the frame stays in view when it gets another width", async ({
  studio,
  page,
}) => {
  await page.keyboard.press("Control+0");
  const seen = async () => {
    const pane = (await page.locator(".viewport").boundingBox())!;
    const art = (await page.locator(".art").boundingBox())!;
    const edge = (await page.locator(".frame-edge").boundingBox())!;
    return art.x >= pane.x && edge.x + edge.width <= pane.x + pane.width;
  };
  const width = page.getByRole("radiogroup", { name: "Frame width" }).first();
  for (const value of ["960", "320", "960"]) {
    await width.getByRole("radio", { name: value, exact: true }).click();
    await expect(page.locator(".frame-size")).toContainText(value);
    await expect.poll(seen).toBe(true);
  }
  // A wide frame makes the canvas smaller only for as long as it needs that.
  const zoom = page.locator(".zoom");
  await expect(zoom).not.toHaveText("100%");
  await width.getByRole("radio", { name: "320", exact: true }).click();
  await expect(zoom).toHaveText("100%");
  await width.getByRole("radio", { name: "960", exact: true }).click();
  // Panels that take space away.
  await page.keyboard.press("Control+j");
  await expect.poll(seen).toBe(true);
});

test("only the keyboard shows where the focus is on the canvas", async ({
  studio,
  page,
}) => {
  const canvas = page.locator(".viewport");
  const ring = () =>
    canvas.evaluate((node) => getComputedStyle(node, "::after").boxShadow);
  const edge = page.locator(".frame-edge");
  const outline = () =>
    edge.evaluate((node) => getComputedStyle(node, "::after").outlineStyle);
  await studio.click(studio.node(0));
  await expect(canvas).toBeFocused();
  expect(await ring()).toBe("none");
  await edge.click();
  expect(await outline()).toBe("none");
  await canvas.focus();
  await page.getByRole("button", { name: "Compare widths" }).focus();
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press("Tab");
    if (await canvas.evaluate((node) => node === document.activeElement)) break;
  }
  await expect(canvas).toBeFocused();
  expect(await ring()).not.toBe("none");
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press("Tab");
    if (await edge.evaluate((node) => node === document.activeElement)) break;
  }
  await expect(edge).toBeFocused();
  expect(await outline()).toBe("solid");
});

test("Studio and the screen have a theme each", async ({ studio, page }) => {
  const own = page.locator("html");
  const screen = studio.screen().locator("html");
  const choose = async (group: string, name: string) => {
    await studio.button("Theme").click();
    await page
      .getByRole("group", { name: group })
      .getByRole("menuitemcheckbox", { name })
      .click();
  };
  await choose("Studio theme", "Light");
  await expect(own).toHaveAttribute("data-ui-theme", "light");
  await expect(screen).toHaveAttribute("data-ui-theme", "light");
  await choose("Screen theme", "Dark");
  await expect(screen).toHaveAttribute("data-ui-theme", "dark");
  await expect(own).toHaveAttribute("data-ui-theme", "light");
  await page.waitForTimeout(300);
  await page.reload();
  await expect(screen).toHaveAttribute("data-ui-theme", "dark");
  await choose("Screen theme", "Same as Studio");
  await expect(screen).toHaveAttribute("data-ui-theme", "light");
  expect(studio.read()).toBe(profile);
});

test("a message about another window ends when that is done", async ({
  browser,
  studio,
  page,
}) => {
  const context = await browser.newContext();
  const second = await context.newPage();
  await second.goto(studio.url);
  const other = new Studio(second, studio.url, studio.file);
  await expect(other.layers().first()).toBeVisible({ timeout: 20000 });
  await other.loaded();
  await other.selectLayer(0);
  await other.dragBy(other.button("Resize right"), 30, 0);
  await expect(page.locator(".save-state")).toContainText("is changing");
  await studio.selectLayer(1);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Delete");
  await expect(status(studio)).toContainText("is editing this file");
  await second.keyboard.press("Escape");
  await second.mouse.up();
  await expect(status(studio)).toHaveText("", { timeout: 2000 });
  await context.close();
});

test("a new file is in the menu without loading the page again", async ({
  studio,
  page,
}) => {
  const file = resolve(dirname(studio.file), "../fixtures/.new-one.tsx");
  const added = file.replace(".new-one", "new-one");
  const menu = page.getByRole("combobox", { name: "Screen", exact: true });
  await expect(menu).toBeVisible();
  try {
    writeFileSync(added, profile);
    await menu.click();
    await expect(page.getByRole("option", { name: "new-one" })).toBeVisible();
  } finally {
    rmSync(added, { force: true });
  }
});

test.describe("one issue", () => {
  test.use({
    source: `import { Box, Stack, Text } from "@lesomnus/nox";
export default () => <Stack><Text>Alone</Text></Stack>;`,
  });
  test("is not called issues", async ({ studio, page }) => {
    const issues = page.locator(".docked").getByRole("button", {
      name: /Issue/,
    });
    await expect(issues).toHaveText("1Issue");
    expect(studio.read()).toContain("Alone");
  });
});

const copy = "apps/studio/.screen-second.tsx";
test.describe("two files", () => {
  test.afterEach(() => rmSync(copy, { force: true }));
  test("undo takes back the latest step, whatever file it changed", async ({
    studio,
    page,
  }) => {
    copyFileSync(studio.file, copy);
    const second = new Studio(page, studio.url, copy);
    const open = async (path: string) => {
      const name = basename(path);
      await page.keyboard.press("Control+o");
      const find = page.getByRole("combobox", { name: "Find a file" });
      await find.fill(relative(".", path));
      await find.press("Enter");
      await expect(page.locator(".save-state")).toContainText(
        `Saved to ${name}`,
        { timeout: 20000 },
      );
      await studio.loaded();
    };
    const width = async (value: number) => {
      await studio.selectLayer(0);
      await studio.field("width").fill(String(value));
      await studio.field("width").press("Enter");
    };
    const at = (value: number) =>
      profile.replace("width={420}", `width={${value}}`);
    await width(430);
    await studio.saved(at(430));
    await open(copy);
    await width(440);
    await second.saved(at(440));
    await open(studio.file);

    // The one in the other file is newer, and a message says where it was.
    await page.keyboard.press("Control+z");
    await expect.poll(second.read).toBe(profile);
    expect(studio.read()).toBe(at(430));
    await expect(status(studio)).toHaveText(
      "Undid “Set width on Stack” in .screen-second.tsx.",
    );
    await page.keyboard.press("Control+z");
    await studio.saved(profile);
    // Forward in the same order.
    await page.keyboard.press("Control+Shift+z");
    await studio.saved(at(430));
    expect(second.read()).toBe(profile);
    await page.keyboard.press("Control+Shift+z");
    await expect.poll(second.read).toBe(at(440));
    await expect(status(studio)).toContainText(
      "Redid “Set width on Stack” in .screen-second.tsx.",
    );
  });
});
