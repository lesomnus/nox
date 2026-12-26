import type { Page } from "@playwright/test";
import { expect, test } from "./studio";

test.use({ agent: "scripted" });

/** What sticks out of the window, or is squeezed into several lines. */
const misplaced = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const { clientWidth, scrollWidth } = document.documentElement;
    if (scrollWidth > clientWidth) found.push(`page ${scrollWidth}`);
    for (const node of document.querySelectorAll<HTMLElement>(
      ".studio-top button, .studio-top [role=radio], .studio-status > *, .slot, .slot > header button, .composer button",
    )) {
      const { left, right, width, height } = node.getBoundingClientRect();
      if (!width) continue;
      const name = node.ariaLabel || node.textContent || node.className;
      if (left < -0.5 || right > clientWidth + 0.5) found.push(`out: ${name}`);
      if (node.closest(".studio-top") && height > 32)
        found.push(`wrapped: ${name}`);
    }
    const items = [...document.querySelectorAll(".studio-top button")]
      .map((node) => ({ node, box: node.getBoundingClientRect() }))
      .filter(({ box }) => box.width)
      .sort((a, b) => a.box.left - b.box.left);
    items.slice(1).forEach(({ node, box }, i) => {
      if (box.left < items[i].box.right - 1)
        found.push(
          `overlap: ${items[i].node.textContent} | ${node.textContent} ${node.ariaLabel}`,
        );
    });
    return found;
  });

/** Notes how wide the canvas is in every frame that is drawn. Returns the least so far. */
async function watchCanvas(page: Page) {
  const least = await page.evaluateHandle(() => {
    const seen = { width: Infinity };
    const look = () => {
      const canvas = document.querySelector(".canvas-area")!;
      seen.width = Math.min(seen.width, canvas.getBoundingClientRect().width);
      requestAnimationFrame(look);
    };
    look();
    return seen;
  });
  return () => least.evaluate(({ width }) => width);
}

test("everything stays reachable from 800 pixels on", async ({
  studio,
  page,
}) => {
  const least = await watchCanvas(page);
  await page.getByRole("button", { name: "Assistant" }).click();
  await expect(page.getByRole("textbox", { name: "Request" })).toBeVisible();
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1280, 720],
    [1240, 700],
    [1239, 700],
    [1100, 640],
    [1024, 640],
    [980, 600],
    [941, 600],
    [940, 600],
    [800, 560],
  ]) {
    await studio.resize(width, height);
    expect(await misplaced(page), `${width} × ${height}`).toEqual([]);
    const canvas = page.getByRole("region", { name: "Canvas" });
    const box = (await canvas.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(319);
    expect(box.height).toBeGreaterThanOrEqual(300);
  }
  expect(await least()).toBeGreaterThanOrEqual(319);
  // What left the toolbar is in a menu.
  await page.getByRole("button", { name: "More tools" }).click();
  await page.getByRole("menuitemcheckbox", { name: "320 px" }).click();
  await expect(page.locator(".art")).toHaveCSS("width", "320px");
  expect(studio.read()).toContain("Lin Park");
});

test("properties and assistant share one place, or stand side by side", async ({
  studio,
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const properties = page.getByRole("region", { name: "Properties" });
  const assistant = page.getByRole("region", { name: "Assistant" });
  await studio.selectLayer(2);
  await expect(properties).toBeVisible();
  await page.keyboard.press("Control+j");
  await expect(assistant).toBeVisible();
  await expect(properties).toHaveCount(0);
  await page.getByRole("textbox", { name: "Request" }).fill("Not sent yet");
  await page.getByRole("tab", { name: "Properties" }).click();
  await expect(properties).toBeVisible();
  await page.getByRole("tab", { name: "Assistant" }).click();
  await expect(page.getByRole("textbox", { name: "Request" })).toHaveValue(
    "Not sent yet",
  );

  await studio.button("Show panels side by side").click();
  await expect(properties).toBeVisible();
  await expect(assistant).toBeVisible();
  // The choice is kept, and waits while the window is too narrow for it.
  await page.setViewportSize({ width: 1000, height: 700 });
  await expect(properties).toHaveCount(0);
  await expect(assistant).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(properties).toBeVisible();
  await page.reload();
  await studio.loaded();
  await expect(properties).toBeVisible();
  await expect(assistant).toBeVisible();
  await studio.button("Show panels as tabs").click();
  await expect(properties).toHaveCount(0);
});

test("panels are resized, hidden and brought back", async ({
  studio,
  page,
}) => {
  const right = page.locator('.slot[data-slot="right"]');
  const width = async () => Math.round((await right.boundingBox())!.width);
  const before = await width();
  const handle = page.getByRole("separator", { name: "Resize right panel" });
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + 2, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x - 58, box.y + 200, { steps: 4 });
  await page.mouse.up();
  await expect.poll(width).toBe(before + 60);
  await page.reload();
  await studio.loaded();
  expect(await width()).toBe(before + 60);

  await studio.button("Hide right panel").click();
  await expect(right).toHaveCount(0);
  await studio.button("Hide left panel").click();
  await expect(page.getByRole("tree")).toHaveCount(0);
  await page.reload();
  await studio.loaded();
  await expect(right).toHaveCount(0);
  await studio.button("Show left panel").click();
  await studio.button("Show right panel").click();
  await expect(page.getByRole("region", { name: "Properties" })).toBeVisible();
  expect(await width()).toBe(before + 60);
});

test("the switch between Design and Preview shows its icons in a narrow window", async ({
  studio,
  page,
}) => {
  await expect(studio.layers().first()).toBeVisible();
  for (const width of [1280, 930, 900, 760]) {
    await page.setViewportSize({ width, height: 720 });
    const icons = page.locator(".studio-mode .segment svg");
    await expect(icons).toHaveCount(2);
    for (const icon of await icons.all())
      await expect
        .poll(async () => (await icon.boundingBox())?.width ?? 0)
        .toBeGreaterThan(10);
  }
});
