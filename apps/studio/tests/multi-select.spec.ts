import type { Page } from "@playwright/test";
import { alpha, board, line } from "./board";
import { expect, test, type Studio } from "./studio";

test.use({ source: board() });

const selected = (page: Page) =>
  page.locator('[role="treeitem"][aria-selected="true"]');
/** Click elements on the canvas, holding Shift from the second one on. */
async function pick(studio: Studio, ...nodes: number[]) {
  const { page } = studio;
  await studio.selectLayer(nodes[0]);
  await page.keyboard.down("Shift");
  for (const n of nodes.slice(1)) {
    const at = await studio.center(studio.node(n));
    await page.mouse.click(at.x, at.y);
  }
  await page.keyboard.up("Shift");
  await expect(selected(page)).toHaveCount(nodes.length);
}

test("Shift+click adds and removes, and a box surrounds the group", async ({
  studio,
  page,
}) => {
  await pick(studio, 2, 4);
  await expect(page.locator(".member")).toHaveCount(2);
  const box = (await studio.selection().boundingBox())!;
  const first = await studio.box(studio.node(2));
  const last = await studio.box(studio.node(4));
  expect(box.y).toBeCloseTo(first.y, 0);
  expect(box.y + box.height).toBeCloseTo(last.y + last.height, 0);
  await expect(page.locator(".handle")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "2 layers" })).toBeVisible();

  await page.keyboard.down("Shift");
  const at = await studio.center(studio.node(4));
  await page.mouse.click(at.x, at.y);
  await page.keyboard.up("Shift");
  await expect(selected(page)).toHaveCount(1);
  await expect(studio.layers().nth(2)).toHaveAttribute("aria-selected", "true");
});

test("dragging over empty canvas selects what the rectangle touches", async ({
  studio,
  page,
}) => {
  const list = await studio.box(studio.node(1));
  const beta = await studio.box(studio.node(3));
  const frame = (await page.locator(".art").boundingBox())!;
  // Around both containers.
  await page.mouse.move(frame.x - 30, frame.y + 10);
  await page.mouse.down();
  await page.mouse.move(list.x + 60, frame.y + frame.height - 25, { steps: 5 });
  await expect(page.locator(".marquee")).toBeVisible();
  // It changes nothing, so there is nothing to save.
  await expect(page.locator(".save-state")).toContainText("Saved to");
  await page.mouse.up();
  await expect(page.locator(".marquee")).toHaveCount(0);
  await expect(selected(page)).toHaveCount(2);
  await expect(studio.layers().nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(studio.layers().nth(5)).toHaveAttribute("aria-selected", "true");

  // Escape brings the earlier selection back.
  await page.mouse.move(frame.x - 30, frame.y + 10);
  await page.mouse.down();
  await page.mouse.move(list.x + 60, beta.y, { steps: 5 });
  await expect(selected(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(selected(page)).toHaveCount(2);
  expect(studio.read()).toBe(board());
});

test("Layers takes ranges with Shift and single rows with Ctrl", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(2);
  await studio
    .layers()
    .nth(4)
    .click({ modifiers: ["Shift"] });
  await expect(selected(page)).toHaveCount(3);
  await studio
    .layers()
    .nth(3)
    .click({ modifiers: ["Control"] });
  await expect(selected(page)).toHaveCount(2);
  // A container replaces the layers in it.
  await studio
    .layers()
    .nth(1)
    .click({ modifiers: ["Control"] });
  await expect(selected(page)).toHaveCount(1);
});

test("the inspector marks mixed values and edits all in one step", async ({
  studio,
  page,
}) => {
  await pick(studio, 2, 3, 4);
  await expect(studio.field("size")).toHaveAttribute("placeholder", "Mixed");
  await page.getByRole("combobox", { name: "size unit" }).click();
  await page.getByRole("option", { name: /^lg/ }).click();
  const large = board(
    line("Alpha", ' size="lg"') +
      line("Beta", ' size="lg"') +
      line("Gamma", ' size="lg"'),
  );
  await studio.saved(large);
  await expect(selected(page)).toHaveCount(3);
  await expect(page.getByRole("combobox", { name: "size unit" })).toHaveText(
    /lg/,
  );
  await studio.button("Undo").click();
  await studio.saved(board());
});

test("numbers of different containers change together", async ({
  studio,
  page,
}) => {
  await pick(studio, 1, 5);
  const padding = studio.field("padding");
  await expect(padding).toHaveAttribute("placeholder", "Mixed");
  await padding.fill("24");
  // Both show it before it is saved.
  await expect(studio.node(1)).toHaveCSS("padding-top", "24px");
  await expect(studio.node(5)).toHaveCSS("padding-top", "24px");
  expect(studio.read()).toBe(board());
  await padding.press("Enter");
  const wide = board()
    .replace("<Stack gap={8}>", "<Stack gap={8} padding={24}>")
    .replace("<Box padding={16}>", "<Box padding={24}>");
  await studio.saved(wide);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+z");
  await studio.saved(board());
});

test("delete, duplicate and wrap work on the group as one step", async ({
  studio,
  page,
}) => {
  await pick(studio, 2, 3);
  await page.keyboard.press("Delete");
  await studio.saved(board(line("Gamma")));
  await expect(selected(page)).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await studio.saved(board());

  await pick(studio, 2, 3);
  await page.keyboard.press("Control+d");
  await studio.saved(
    board(alpha + line("Beta") + alpha + line("Beta") + line("Gamma")),
  );
  await expect(studio.layers().nth(4)).toHaveAttribute("aria-selected", "true");
  await expect(studio.layers().nth(5)).toHaveAttribute("aria-selected", "true");
  await expect(selected(page)).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await studio.saved(board());

  // Not adjacent, so the wrapped layers are gathered at the first one.
  await pick(studio, 2, 4);
  await page.keyboard.press("Shift+A");
  const wrapped = `        <Stack gap={8}>
          <Text size="sm">Alpha</Text>
          <Text>Gamma</Text>
        </Stack>
`;
  await studio.saved(board(wrapped + line("Beta")));
  await expect(studio.layers().nth(2)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+z");
  await studio.saved(board());
});

test("a group drags to another container together", async ({
  studio,
  page,
}) => {
  await pick(studio, 2, 3);
  const from = await studio.center(studio.node(3));
  const delta = await studio.box(studio.node(6));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(delta.x + 5, delta.y + 2, { steps: 8 });
  await expect(page.locator(".drop-target .name-tag")).toHaveText(
    "2 layers → Box",
  );
  // The app already shows the result.
  await expect(studio.node(1)).toHaveText("Gamma");
  expect(studio.read()).toBe(board());
  await page.mouse.up();
  await studio.saved(
    board(line("Gamma"), alpha + line("Beta") + line("Delta")),
  );
  await expect(selected(page)).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await studio.saved(board());
});
