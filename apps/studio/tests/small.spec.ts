import { expect, test } from "./studio";

const small = (names: string[]) => `import { Stack, Text } from "@lesomnus/nox";
export default () => (
  <Stack gap={4} padding={20} align="start" width={300}>
${names.map((n) => `    <Text size="xs" height={9}>${n}</Text>\n`).join("")}  </Stack>
);
`;
test.use({ source: small(["One", "Two", "Three"]) });

test("a small selected element is dragged and not resized", async ({
  studio,
  page,
}) => {
  await page.keyboard.press("Control+0");
  for (const zoom of ["100%", "75%"]) {
    await studio.click(studio.node(1), { modifiers: ["ControlOrMeta"] });
    await expect(studio.selection()).toBeVisible();
    await expect(page.getByRole("button", { name: "Zoom" })).toHaveText(zoom);
    const box = await studio.box(studio.node(1));
    // Everywhere in the element, a press is about the element.
    for (const x of [0.25, 0.5, 0.75])
      for (const y of [0.25, 0.5, 0.75]) {
        const hit = await page.evaluate(
          ([x, y]) => document.elementFromPoint(x, y)?.className,
          [box.x + box.width * x, box.y + box.height * y],
        );
        expect(hit).not.toContain("handle");
      }
    // The handles are around it, each with a size that can be hit. Zoomed out, there is no room.
    const handles = page.locator(".handle");
    await expect(handles).toHaveCount(zoom === "100%" ? 8 : 0);
    for (const handle of await handles.all()) {
      const own = (await handle.boundingBox())!;
      expect(Math.min(own.width, own.height)).toBeGreaterThanOrEqual(3);
    }
    await page.keyboard.press("Control+Minus");
  }
  // Also when it looks large, and right at its edge.
  await page.keyboard.press("Control+0");
  for (const zoom of ["150%", "200%", "300%", "400%"]) {
    await page.keyboard.press("Control+=");
    await page.keyboard.press("Shift+2");
    await page.keyboard.press("Control+0");
    while ((await page.locator(".zoom").textContent()) !== zoom)
      await page.keyboard.press("Control+=");
    const box = await studio.box(studio.node(1));
    for (const [x, y] of [
      [box.width / 2, 2],
      [box.width / 2, box.height - 2],
      [2, box.height / 2],
      [box.width - 2, 2],
    ]) {
      const hit = await page.evaluate(
        ([x, y]) => document.elementFromPoint(x, y)?.className,
        [box.x + x, box.y + y],
      );
      expect(hit, zoom).not.toContain("handle");
    }
  }
  await page.keyboard.press("Control+0");
  const last = await studio.box(studio.node(3));
  await studio.dragBy(studio.node(1), 0, 60);
  await expect(page.locator(".drop-slot, .drop-line").first()).toBeVisible();
  expect(last.height).toBeLessThan(10);
  await page.mouse.up();
  await studio.saved(small(["Two", "Three", "One"]));
});
