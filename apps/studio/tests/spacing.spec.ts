import { expect, profile, test } from "./studio";

test("gap and padding regions drag to a new value", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await expect(page.locator('.spacing[data-kind="gap"]')).toHaveCount(2);
  await studio.dragBy(studio.button("Gap 1"), 0, 12);
  await expect(studio.node(0)).toHaveCSS("gap", "28px");
  await expect(page.locator(".pointer-badge")).toHaveText("28");
  await expect(studio.field("gap")).toHaveValue("28");
  expect(studio.read()).toBe(profile);
  await page.mouse.up();
  const gapped = profile.replace("gap={16}", "gap={28}");
  await studio.saved(gapped);
  // Dragging the right padding inwards makes it larger.
  await studio.dragBy(studio.button("Padding right"), -8, 0);
  await page.mouse.up();
  await studio.saved(gapped.replace("padding={24}", "padding={32}"));
  await page.keyboard.press("Control+z");
  await studio.saved(gapped);
  await page.keyboard.press("Control+z");
  await studio.saved(profile);
});

test("Escape cancels a gap drag", async ({ studio, page }) => {
  await studio.selectLayer(0);
  await studio.dragBy(studio.button("Gap 1"), 0, 12);
  await expect(studio.node(0)).toHaveCSS("gap", "28px");
  await page.keyboard.press("Escape");
  await expect(studio.node(0)).toHaveCSS("gap", "16px");
  await page.mouse.up();
  expect(studio.read()).toBe(profile);
});

test.describe("tokens", () => {
  const source = profile.replace("gap={16}", 'gap="sm"');
  test.use({ source });
  test("a dragged token moves to the nearest token", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(0);
    await studio.dragBy(studio.button("Gap 1"), 0, 9);
    await expect(page.locator(".pointer-badge")).toHaveText("lg · 16");
    await page.mouse.up();
    await studio.saved(source.replace('"sm"', '"lg"'));
  });
});
