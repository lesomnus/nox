import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { createServer } from "vite";
import { expect, Studio, test as base } from "../tests/studio";

/*
 * Takes the pictures of guide.md. Run it after a change of the interface:
 * npx playwright test --config apps/studio/docs/playwright.config.ts
 */
const test = base.extend({
  // As in the tests, with a name that looks good in a picture.
  studio: async ({ page }, use) => {
    const root = resolve("apps/studio");
    const dir = mkdtempSync(resolve(root, ".screen-"));
    const file = resolve(dir, "campaign.tsx");
    writeFileSync(file, readFileSync(resolve(root, "fixtures/gallery.tsx")));
    process.env.NOX_SCREEN = file;
    process.env.NOX_STUDIO_STATE_DIR = resolve(dir, "state");
    process.env.NOX_STUDIO_AGENT = "scripted";
    const server = await createServer({
      configFile: resolve(root, "vite.config.ts"),
      logLevel: "warn",
      server: { port: 0 },
    });
    try {
      await server.listen();
      const url = server.resolvedUrls!.local[0];
      await page.goto(url);
      const studio = new Studio(page, url, file);
      await expect(studio.layers().first()).toBeVisible({ timeout: 20_000 });
      await studio.loaded();
      await page
        .getByRole("toolbar", { name: "Studio" })
        .getByRole("radio", { name: "960" })
        .check();
      await page.keyboard.press("Shift+Digit1");
      await use(studio);
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
});
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" });

const shoot = async (page: Page, name: string) => {
  await expect(page.locator(".save-state")).not.toContainText("Saving");
  // Nothing under the pointer is marked.
  await page.mouse.move(720, 885);
  await page.waitForTimeout(600);
  await page.screenshot({
    path: `apps/studio/docs/images/${name}.png`,
    animations: "disabled",
  });
};
const grid = (studio: Studio) =>
  studio.layers().filter({ hasText: /^Grid/ }).first();

test("overview", async ({ studio, page }) => {
  await studio.click(
    studio.screen().getByText("Mountains at dusk, first selection"),
  );
  await expect(studio.selection()).toHaveCount(1);
  await shoot(page, "overview");
});

test("insert", async ({ studio, page }) => {
  await studio.selectLayer(1);
  await page.keyboard.press("/");
  await page.getByRole("combobox", { name: "Find a component" }).fill("but");
  await expect(page.getByRole("option").first()).toBeVisible();
  await shoot(page, "insert");
});

test("text", async ({ studio, page }) => {
  await studio.click(studio.screen().getByText("Taken from the northern"), {
    modifiers: ["ControlOrMeta"],
  });
  await page.keyboard.press("Enter");
  await expect(page.locator(".text-editor")).toBeFocused();
  await shoot(page, "text");
});

test("responsive", async ({ studio, page }) => {
  await page
    .getByRole("toolbar", { name: "Studio" })
    .getByRole("button", { name: "Compare widths" })
    .click();
  await studio.loaded();
  await grid(studio).click();
  await page.keyboard.press("Shift+Digit1");
  await shoot(page, "responsive");
});

test("components", async ({ studio, page }) => {
  await studio.selectLayer(0);
  await page.getByRole("tab", { name: "Components" }).click();
  await shoot(page, "components");
});

test("a component", async ({ studio, page }) => {
  await studio.click(studio.screen().getByText("Photographer"), {
    modifiers: ["ControlOrMeta"],
  });
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("Control+/");
  await page
    .getByRole("combobox", { name: "Find an action" })
    .fill("create component");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Create component" });
  await dialog.getByLabel("Name").fill("Photographer");
  await dialog.getByRole("radio", { name: "This file" }).check();
  await shoot(page, "create-component");
  await dialog.getByRole("button", { name: "Create component" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(studio.selection()).toHaveCount(1);
  await expect(studio.button("Edit component")).toBeVisible();
  await shoot(page, "instance");
  await studio.button("Edit component").click();
  await expect(
    page.getByRole("navigation", { name: "Open component" }),
  ).toContainText("Photographer");
  await studio.loaded();
  await studio.click(studio.screen().getByText("Seoul"), {
    modifiers: ["ControlOrMeta"],
  });
  await expect(studio.selection()).toHaveCount(1);
  await shoot(page, "edit-component");
});

test("open file", async ({ studio, page }) => {
  await expect(studio.layers().first()).toBeVisible();
  await page.keyboard.press("Control+o");
  await page.getByRole("combobox", { name: "Find a file" }).fill("fixtures");
  await expect(page.getByRole("option").first()).toBeVisible();
  await shoot(page, "open-file");
});

test("new screen", async ({ studio, page }) => {
  await expect(studio.layers().first()).toBeVisible();
  await page.keyboard.press("Control+o");
  await page.getByRole("option", { name: /New screen/ }).click();
  const dialog = page.getByRole("dialog", { name: "New screen" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("order-list");
  await dialog.getByRole("combobox", { name: "Folder" }).fill("src/screens");
  await dialog.getByRole("radio", { name: "List" }).check();
  await shoot(page, "new-screen");
});

test("assistant and history", async ({ studio, page }) => {
  const input = page.getByRole("textbox", { name: "Request" });
  await studio.selectLayer(0);
  await page.keyboard.press("Control+j");
  await input.fill("Make this section more compact");
  await input.press("Enter");
  const save = page.getByRole("button", { name: "Save", exact: true }).first();
  await expect(save).toBeVisible({ timeout: 40_000 });
  await shoot(page, "assistant");
  await save.click();
  await expect(page.locator(".save-state")).toContainText("Saved to");
  await studio.layers().nth(1).click();
  await page.keyboard.press("Control+d");
  await expect(page.locator(".save-state")).toContainText("Saved to");
  await page.keyboard.press("h");
  await page
    .getByRole("region", { name: "Saved changes" })
    .getByText("Make this section more compact")
    .first()
    .click();
  await shoot(page, "history");
});

test("two windows", async ({ studio, page, browser }) => {
  const context = await browser.newContext();
  const other = new Studio(await context.newPage(), studio.url, studio.file);
  await other.page.goto(studio.url);
  await expect(other.layers().first()).toBeVisible({ timeout: 20_000 });
  await grid(other).click();
  await studio.selectLayer(1);
  await expect(
    page.getByRole("img", { name: "Selected by Window 2" }).first(),
  ).toBeVisible();
  await shoot(page, "windows");
  await context.close();
});

test("a problem", async ({ studio, page }) => {
  studio.write(
    studio
      .read()
      .replace("  return (", '  throw new Error("No photo");\n  return ('),
  );
  await expect(page.locator(".problem-notice")).toContainText("No photo");
  await shoot(page, "problem");
});
