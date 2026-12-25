import { board } from "./board";
import { expect, test } from "./studio";

const source = `import { Box, Layer, LayerItem, Stack, Text } from "@lesomnus/nox";
export default () => (
  <Stack gap={20} padding={20} width={400}>
    <Box width={200} height={40} background="surface" />
    <Box width={120} height={40} background="surface" />
    <Layer width={300} height={120}>
      <LayerItem x={10} y={10}>
        <Box width={60} height={30} background="surface" />
      </LayerItem>
    </Layer>
  </Stack>
);
`;

test.describe("sizes and offsets", () => {
  test.use({ source });
  test("a size snaps to a sibling and shows a guide, unless Ctrl is held", async ({
    studio,
    page,
  }) => {
    await page.keyboard.press("Control+0");
    await studio.selectLayer(2);
    await studio.dragBy(studio.button("Resize right"), 77, 0);
    await expect(studio.node(2)).toHaveCSS("width", "200px");
    await expect(page.locator(".guide").first()).toBeVisible();
    await expect(page.locator(".guide span")).toContainText(["= 200"]);
    await page.keyboard.down("Control");
    await page.mouse.move(0, 0);
    await page.keyboard.up("Control");
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(page.locator(".guide")).toHaveCount(0);
    // The handles are back at their places, too.
    await expect(studio.selection()).toHaveCSS("width", "120px");

    await page.keyboard.down("Control");
    await studio.dragBy(studio.button("Resize right"), 77, 0);
    await expect(studio.node(2)).toHaveCSS("width", "197px");
    await page.mouse.up();
    await page.keyboard.up("Control");
    await studio.saved(source.replace("width={120}", "width={197}"));
  });

  test("a drag right after a cancelled one starts from the restored size", async ({
    studio,
    page,
  }) => {
    await page.keyboard.press("Control+0");
    await studio.selectLayer(2);
    await studio.dragBy(studio.button("Resize right"), 77, 0);
    await expect(studio.selection()).toHaveCSS("width", "200px");
    // All at once, before the canvas can show that the first drag is over.
    await studio.button("Resize right").evaluate((handle) => {
      const { x, y } = handle.getBoundingClientRect();
      const send = (target: Element, type: string, by: number) =>
        target.dispatchEvent(
          new PointerEvent(type, {
            clientX: x + by,
            clientY: y,
            ctrlKey: true,
            bubbles: true,
          }),
        );
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      send(handle, "pointerdown", 0);
      send(document.body, "pointermove", 77);
    });
    await expect(studio.node(2)).toHaveCSS("width", "197px");
    await page.mouse.up();
    await studio.saved(source.replace("width={120}", "width={197}"));
  });

  test("an offset snaps to the middle of its Layer", async ({
    studio,
    page,
  }) => {
    await page.keyboard.press("Control+0");
    await studio.selectLayer(4);
    // The middle is at 120, 45. The drag stops a little before it.
    await studio.dragBy(studio.node(4), 108, 33);
    await expect(page.locator(".guide")).toHaveCount(4);
    await expect(page.locator(".size-badge")).toHaveText("X 120, Y 45");
    await page.mouse.up();
    await studio.saved(source.replace("x={10} y={10}", "x={120} y={45}"));
  });
});

test.describe("spacing", () => {
  test.use({ source: board() });
  test("a gap names the token it meets and Shift writes it", async ({
    studio,
    page,
  }) => {
    await page.keyboard.press("Control+0");
    await studio.selectLayer(1);
    await studio.dragBy(studio.button("Gap 1"), 0, 3);
    const badge = page.locator(".pointer-badge");
    await expect(badge).toHaveText("12 · Shift for md");
    await page.keyboard.down("Shift");
    const at = await studio.center(studio.button("Gap 1"));
    await page.mouse.move(at.x, at.y + 1);
    await page.mouse.move(at.x, at.y + 2);
    await expect(badge).toHaveText(/^(md · 12|lg · 16)$/);
    await page.mouse.up();
    await page.keyboard.up("Shift");
    await expect.poll(studio.read).toMatch(/<Stack gap="(md|lg)">/);
  });

  test("equal spacing elsewhere is marked", async ({ studio, page }) => {
    await page.keyboard.press("Control+0");
    await studio.selectLayer(1);
    await studio.dragBy(studio.button("Gap 1"), 0, 11);
    // The outer Stack has a gap of 20.
    await expect(page.locator(".pointer-badge")).toHaveText("20");
    await expect(page.locator(".equal").first()).toBeVisible();
    await page.mouse.up();
    await studio.saved(board().replace("gap={8}", "gap={20}"));
  });
});
