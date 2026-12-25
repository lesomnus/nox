import { expect, laidOut, profile, test } from "./studio";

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

test("padding is set for all sides, per axis or per side", async ({
  studio,
  page,
}) => {
  test.setTimeout(90_000);
  const sides = page.getByRole("radiogroup", { name: "Padding sides" });
  const mode = (name: string) => sides.getByRole("radio", { name });
  const set = async (name: string, value: string) => {
    await studio.field(name).fill(value);
    await studio.field(name).press("Enter");
  };
  await studio.selectLayer(0);
  await expect(mode("All sides")).toBeChecked();
  await expect(studio.field("padding")).toHaveValue("24");

  // Showing more fields changes nothing, and empty ones tell what applies.
  await mode("Each side").check({ force: true });
  await expect(studio.field("padding")).toHaveCount(0);
  await expect(studio.field("paddingLeft")).toHaveAttribute(
    "placeholder",
    "24",
  );
  expect(studio.read()).toBe(profile);
  await set("paddingLeft", "40");
  await studio.saved(
    laidOut(
      "width={420}",
      "gap={16}",
      "padding={24}",
      "paddingLeft={40}",
      'background="#232427"',
    ),
  );
  await expect(studio.node(0)).toHaveCSS("padding", "24px 24px 24px 40px");

  // The region on the canvas changes the property that decides about its side.
  await studio.dragBy(studio.button("Padding left"), 8, 0);
  await page.mouse.up();
  await expect(studio.node(0)).toHaveCSS("padding", "24px 24px 24px 48px");
  await expect.poll(studio.read).toContain("padding={24}");
  await expect.poll(studio.read).toContain("paddingLeft={48}");

  // Fewer fields write what they show, as one step.
  await mode("Horizontal and vertical").check({ force: true });
  await expect.poll(studio.read).toMatch(/paddingX=\{48\}\s+paddingY=\{24\}/);
  await expect(studio.node(0)).toHaveCSS("padding", "24px 48px");
  await mode("All sides").check({ force: true });
  await studio.saved(
    laidOut('width={420} gap={16} padding={48} background="#232427"'),
  );
  await page.keyboard.press("Control+z");
  await expect(mode("Horizontal and vertical")).toBeChecked();
  await expect(studio.node(0)).toHaveCSS("padding", "24px 48px");
});
