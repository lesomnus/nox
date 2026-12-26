import type { Page } from "@playwright/test";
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

/** Cancels a drag and starts another one before the canvas can show that the first is over. */
const cancelAndDrag = (
  page: Page,
  from: { x: number; y: number },
  by: { x: number; y: number },
) =>
  page.evaluate(
    ([from, by]) => {
      const send = (target: Element, type: string, x: number, y: number) =>
        target.dispatchEvent(
          new PointerEvent(type, {
            clientX: x,
            clientY: y,
            ctrlKey: type === "pointermove",
            bubbles: true,
          }),
        );
      const target = document.elementFromPoint(from.x, from.y)!;
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      send(target, "pointerdown", from.x, from.y);
      send(document.body, "pointermove", from.x + by.x, from.y + by.y);
    },
    [from, by],
  );

test.describe("after a cancelled drag", () => {
  test.describe("an offset", () => {
    test.use({ source });
    test("starts from the restored one", async ({ studio, page }) => {
      await page.keyboard.press("Control+0");
      await studio.selectLayer(4);
      const item = studio.node(4);
      const place = await studio.center(item);
      // Ctrl before the press would take the element inside.
      await studio.dragBy(item, 10, 10);
      await page.keyboard.down("Control");
      await page.mouse.move(place.x + 60, place.y + 20);
      await expect(studio.field("x")).toHaveValue("70");
      await page.keyboard.up("Control");
      await cancelAndDrag(
        page,
        { x: place.x + 60, y: place.y + 20 },
        { x: 25, y: 5 },
      );
      await expect(studio.field("x")).toHaveValue("35");
      await page.mouse.up();
      await studio.saved(source.replace("x={10} y={10}", "x={35} y={15}"));
    });
  });
  test.describe("spacing and places", () => {
    test.use({ source: board() });
    test("spacing starts from the restored one", async ({ studio, page }) => {
      await page.keyboard.press("Control+0");
      await studio.selectLayer(0);
      const gap = studio.button("Gap 1");
      const { x, y } = await studio.center(gap);
      await page.keyboard.down("Control");
      await studio.dragBy(gap, 0, 40);
      await expect(studio.field("gap")).toHaveValue("60");
      // By then the app has run a version with it, which the layers are from.
      await page.waitForTimeout(1000);
      await page.keyboard.up("Control");
      await cancelAndDrag(page, { x, y }, { x: 0, y: 10 });
      await expect(studio.field("gap")).toHaveValue("30");
      await page.mouse.up();
      await studio.saved(board().replace("gap={20}", "gap={30}"));
    });
    test("a layer goes to a place among the restored ones", async ({
      studio,
      page,
    }) => {
      await page.keyboard.press("Control+0");
      await studio.selectLayer(2);
      const first = await studio.center(studio.node(2));
      const last = await studio.box(studio.node(4));
      const bottom = last.y + last.height - 2;
      await studio.dragBy(studio.node(2), 0, bottom - first.y);
      await expect(studio.node(1)).toHaveText("BetaGammaAlpha");
      // Beta is where Alpha was, until the first drag is taken back.
      await cancelAndDrag(
        page,
        { x: first.x, y: first.y },
        { x: 0, y: bottom - first.y },
      );
      await expect(studio.node(1)).toHaveText("AlphaGammaBeta");
      await page.mouse.up();
      await expect.poll(studio.read).toMatch(/Alpha[^]*Gamma[^]*Beta[^]*Delta/);
    });
  });
});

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
