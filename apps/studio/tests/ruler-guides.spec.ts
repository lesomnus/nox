import type { Page } from "@playwright/test";
import { board } from "./board";
import { expect, test, type Studio } from "./studio";

test.use({ source: board() });

const guides = (page: Page) => page.locator(".ruler-guide");
/** Where a place in the frame is in the window. */
async function inFrame(studio: Studio, x: number, y: number) {
  const frame = (await studio.page.locator(".art").boundingBox())!;
  const { zoom } = await studio.page.evaluate(() => ({
    zoom:
      document.querySelector<HTMLElement>(".art")!.getBoundingClientRect()
        .width / document.querySelector<HTMLElement>(".art")!.offsetWidth,
  }));
  return { x: frame.x + x * zoom, y: frame.y + y * zoom };
}
/** Pulls a line out of a ruler to a place in the frame. */
async function pull(studio: Studio, axis: "x" | "y", at: number) {
  const { page } = studio;
  const pane = (await page.locator(".viewport").boundingBox())!;
  const to = await inFrame(
    studio,
    axis === "x" ? at : 60,
    axis === "y" ? at : 60,
  );
  // The left ruler has the lines that stand, and the upper one those that lie.
  if (axis === "x") await page.mouse.move(pane.x + 8, pane.y + 200);
  else await page.mouse.move(pane.x + 200, pane.y + 8);
  await page.mouse.down();
  await page.mouse.move(to.x + 9, to.y + 9, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 2 });
}

test("a drag from a ruler makes a line that stays, and leads back out", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(2);
  await pull(studio, "x", 100);
  await expect(page.locator(".marquee")).toHaveCount(0);
  await expect(guides(page)).toHaveText("100");
  await page.mouse.up();
  await expect(guides(page)).toHaveAttribute("data-at", "100");
  // The selection is the same, and so is the file.
  await expect(studio.layers().nth(2)).toHaveAttribute("aria-selected", "true");
  await pull(studio, "y", 60);
  await page.mouse.up();
  await expect(guides(page)).toHaveCount(2);
  await page.screenshot({ path: "/tmp/ad37-guides.png" });
  expect(studio.read()).toBe(board());

  // Escape leaves it where it was.
  const line = await inFrame(studio, 100, 150);
  await page.mouse.move(line.x, line.y);
  await page.mouse.down();
  await page.mouse.move(line.x + 40, line.y, { steps: 3 });
  await expect(page.locator('.ruler-guide[data-axis="x"]')).toHaveText("140");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator('.ruler-guide[data-axis="x"]')).toHaveText("100");

  await page.reload();
  await expect(studio.layers().first()).toBeVisible({ timeout: 20_000 });
  await studio.loaded();
  await expect(guides(page)).toHaveCount(2);

  const again = await inFrame(studio, 100, 150);
  const pane = (await page.locator(".viewport").boundingBox())!;
  await page.mouse.move(again.x, again.y);
  await page.mouse.down();
  await page.mouse.move(pane.x + 6, again.y, { steps: 5 });
  await page.mouse.up();
  await expect(guides(page)).toHaveText("60");

  // They come and go with the rulers.
  await page.locator(".viewport").focus();
  await page.keyboard.press("Shift+r");
  await expect(guides(page)).toHaveCount(0);
  await page.keyboard.press("Shift+r");
  await expect(guides(page)).toHaveCount(1);
  const free = await inFrame(studio, 470, 300);
  await page.mouse.click(free.x, free.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Clear guides" }).click();
  await expect(guides(page)).toHaveCount(0);
});

test("a drag on the canvas still selects", async ({ studio, page }) => {
  const frame = (await page.locator(".art").boundingBox())!;
  await page.mouse.move(frame.x - 10, frame.y + 10);
  await page.mouse.down();
  await page.mouse.move(frame.x + 80, frame.y + frame.height - 25, {
    steps: 5,
  });
  await expect(page.locator(".marquee")).toBeVisible();
  await page.mouse.up();
  await expect(guides(page)).toHaveCount(0);
  await expect(
    studio.page.locator('[role="treeitem"][aria-selected="true"]'),
  ).toHaveCount(2);
});

test("an edge that is dragged stops at a line", async ({ studio, page }) => {
  await pull(studio, "x", 310);
  await page.mouse.up();
  await studio.selectLayer(0);
  const handle = page.getByRole("button", { name: "Resize right" });
  const box = (await handle.boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const edge = await inFrame(studio, 312, 0);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(edge.x + 20, from.y, { steps: 4 });
  await page.mouse.move(edge.x, from.y, { steps: 2 });
  await expect(page.locator(".selection .size-badge")).toContainText("310 ×");
  await page.mouse.up();
  await studio.saved(board().replace("width={400}", "width={310}"));
});

test.describe("a LayerItem", () => {
  const layer = (
    x: number,
  ) => `import { Layer, LayerItem, Text } from "@lesomnus/nox";
export default function Board() {
  return (
    <Layer width={400} height={300}>
      <LayerItem x={${x}} y={40}>
        <Text>Alpha</Text>
      </LayerItem>
    </Layer>
  );
}
`;
  test.use({ source: layer(20) });
  test("that is dragged stops there as well", async ({ studio, page }) => {
    await pull(studio, "x", 150);
    await page.mouse.up();
    await studio.selectLayer(1);
    const at = await studio.center(studio.node(1));
    const by =
      (await inFrame(studio, 152, 0)).x - (await inFrame(studio, 20, 0)).x;
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + by, at.y, { steps: 6 });
    await page.mouse.up();
    await studio.saved(layer(150));
  });
});
