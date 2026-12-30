import type { Route } from "@playwright/test";
import { expect, test } from "./studio";

const row = (...names: string[]) =>
  `import { Stack, Text } from "@lesomnus/nox";
export default function List(){return <Stack direction="row" gap={20} padding={20}>${names.map((n) => `<Text>${n}</Text>`).join("")}</Stack>}`;
test.use({ source: row("Alpha", "Beta", "Gamma") });

test("dragging on the canvas shows an insertion line and moves once", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  const target = await studio.box(studio.node(1));
  const from = await studio.center(studio.node(3));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(target.x + 5, from.y, { steps: 6 });
  // The others make room, in the app itself.
  const slot = page.locator(".drop-slot");
  await expect
    .poll(async () => (await slot.boundingBox())?.x)
    .toBeCloseTo(target.x, 0);
  await expect(studio.node(0)).toHaveText("GammaAlphaBeta");
  await expect(studio.layers().nth(1)).toContainText("Gamma");
  // What is dragged is only drawn paler.
  const opacity = page.getByRole("spinbutton", { name: "Opacity" });
  await expect(opacity).toHaveAttribute("placeholder", "100");
  expect(studio.read()).toBe(row("Alpha", "Beta", "Gamma"));
  await page.mouse.up();
  await studio.saved(row("Gamma", "Alpha", "Beta"));
  await expect(studio.layers().nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+z");
  await studio.saved(row("Alpha", "Beta", "Gamma"));
});

test("Escape returns a dragged element and arrow keys reorder", async ({
  studio,
  page,
}) => {
  const from = await studio.center(studio.node(1));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 150, from.y, { steps: 6 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".drop-slot")).toHaveCount(0);
  await expect(studio.node(0)).toHaveText("AlphaBetaGamma");
  await expect(studio.node(1)).toHaveCSS("translate", "none");
  expect(studio.read()).toBe(row("Alpha", "Beta", "Gamma"));
  await page.keyboard.press("ArrowRight");
  await studio.saved(row("Beta", "Alpha", "Gamma"));
  await expect(studio.layers().nth(2)).toHaveAttribute("aria-selected", "true");
});

test("dragging in Layers opens a slot and can go back a row", async ({
  studio,
  page,
}) => {
  const layers = studio.layers();
  const slot = page.locator(".layer-slot[data-drop]");
  const height = (await layers.last().boundingBox())!.height;
  const pointAt = async (index: number) => {
    const box = (await layers.nth(index).boundingBox())!;
    await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 6 });
    await page.mouse.move(box.x + 61, box.y + box.height / 2);
  };
  await layers.nth(3).hover();
  await page.mouse.down();
  await pointAt(1);
  await expect(slot).toHaveAttribute("data-drop", "before");
  await expect(slot).toHaveCSS("height", height + "px");
  const open = (await slot.boundingBox())!;
  await page.mouse.move(open.x + 60, open.y + open.height / 2);
  // Cross just one pixel into the displaced row on the return trip.
  const displaced = (await layers.nth(1).boundingBox())!;
  await page.mouse.move(open.x + 60, displaced.y + 1);
  await page.mouse.move(open.x + 61, displaced.y + 1);
  await expect
    .poll(async () => (await slot.boundingBox())?.y)
    .toBeCloseTo(open.y + height, 0);
  await page.mouse.up();
  await studio.saved(row("Alpha", "Gamma", "Beta"));
  await expect(slot).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await studio.saved(row("Alpha", "Beta", "Gamma"));
  await studio.selectLayer(1);
  await page.keyboard.press("Alt+ArrowDown");
  await studio.saved(row("Beta", "Alpha", "Gamma"));
});

test("a rejected move is shown at once and rolled back", async ({
  studio,
  page,
}) => {
  const before = studio.read();
  const request = new Promise<Route>((resolve) => {
    void page.route("**/__nox/server/v1/rpc", (route) =>
      route
        .request()
        .postDataJSON()
        .op.match(/^task\.(batch|run)$/)
        ? resolve(route)
        : route.continue(),
    );
  });
  await studio.layers().last().dragTo(studio.layers().nth(1));
  const paused = await request;
  await expect(studio.node(0)).toHaveText("GammaAlphaBeta");
  await expect(studio.layers().nth(1)).toContainText("Gamma");
  expect(studio.read()).toBe(before);
  const { requestId } = paused.request().postDataJSON();
  await paused.fulfill({
    json: {
      ok: false,
      requestId,
      epoch: "test",
      seq: 0,
      error: { code: "edit_rejected", message: "Not today." },
    },
  });
  await expect(page.getByRole("alert")).toContainText("Not today.");
  await expect(studio.node(0)).toHaveText("AlphaBetaGamma");
  await expect(studio.layers().nth(1)).toContainText("Alpha");
});
