import { expect, profile, test } from "./studio";

/*
 * The least that has to work in a browser. `playwright.browsers.config.ts` runs this file in
 * Firefox and WebKit. The other specs run in Chromium only.
 */

test("opens a screen", async ({ studio }) => {
  await expect(studio.layers()).toHaveCount(5);
  await expect(studio.screen().getByText("Designer")).toBeVisible();
  expect(studio.read()).toBe(profile);
});

test("selects on the canvas and in Layers", async ({ studio }) => {
  await studio.click(studio.node(3));
  await expect(studio.selection()).toHaveCount(1);
  await studio.selectLayer(0);
  await expect(studio.field("gap")).toHaveValue("16");
  const outline = (await studio.selection().boundingBox())!;
  const element = await studio.box(studio.node(0));
  expect(Math.abs(outline.width - element.width)).toBeLessThan(3);
  expect(Math.abs(outline.x - element.x)).toBeLessThan(3);
});

test("edits a value, undoes it and repeats it", async ({ studio, page }) => {
  await studio.selectLayer(0);
  await studio.field("gap").fill("12");
  await studio.field("gap").press("Enter");
  const edited = profile.replace("gap={16}", "gap={12}");
  await studio.saved(edited);
  await expect(studio.node(0)).toHaveCSS("row-gap", "12px");
  await page.keyboard.press("Control+z");
  await studio.saved(profile);
  await expect(studio.node(0)).toHaveCSS("row-gap", "16px");
  await page.keyboard.press("Control+Shift+z");
  await studio.saved(edited);
});

test("resizes with a drag, which is one step", async ({ studio, page }) => {
  await page.keyboard.press("Control+0");
  await studio.selectLayer(0);
  await studio.dragBy(studio.button("Resize right"), -40, 0);
  await expect(studio.node(0)).toHaveCSS("width", "380px");
  expect(studio.read()).toBe(profile);
  await page.mouse.up();
  await studio.saved(profile.replace("width={420}", "width={380}"));
  await page.keyboard.press("Control+z");
  await studio.saved(profile);
});

test("types a text on the canvas", async ({ studio, page }) => {
  await studio.click(studio.node(3), { modifiers: ["ControlOrMeta"] });
  await page.keyboard.press("Enter");
  await expect(page.locator(".text-editor")).toBeFocused();
  await page.keyboard.type("Engineer");
  await page.keyboard.press("Enter");
  await studio.saved(profile.replace("Designer", "Engineer"));
});

test("Preview gives the keyboard and the pointer to the app", async ({
  studio,
  page,
}) => {
  const follow = studio
    .screen()
    .getByRole("button", { name: "Follow", includeHidden: true });
  await page.keyboard.press("p");
  await expect(page.getByRole("radio", { name: "Preview" })).toBeChecked();
  await studio.click(follow);
  await expect(follow).toHaveText("Following");
  await page.keyboard.press("Control+e");
  await expect(page.getByRole("radio", { name: "Design" })).toBeChecked();
  await studio.click(follow);
  await expect(follow).toHaveText("Following");
  expect(studio.read()).toBe(profile);
});

test("the screen has another origin and cannot reach Studio", async ({
  studio,
  page,
}) => {
  const frame = (await (await studio.node(0).elementHandle())!.ownerFrame())!;
  expect(new URL(frame.url()).origin).not.toBe(new URL(page.url()).origin);
  const reached = await frame.evaluate(() => {
    try {
      return !!parent.document.body;
    } catch {
      return false;
    }
  });
  expect(reached).toBe(false);
});
