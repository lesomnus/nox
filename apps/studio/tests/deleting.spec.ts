import { alpha, board, line } from "./board";
import { expect, test } from "./studio";

test.use({ source: board() });

test("Delete leaves nothing selected, so the container stays", async ({
  studio,
  page,
}) => {
  const selected = page.locator('[role="treeitem"][aria-selected="true"]');
  await studio.click(studio.node(3), { modifiers: ["ControlOrMeta"] });
  // Faster than any answer of the server.
  for (let i = 0; i < 3; i++) await page.keyboard.press("Delete");
  const without = board(alpha + line("Gamma"));
  await studio.saved(without);
  await expect(selected).toHaveCount(0);
  await page.keyboard.press("Delete");
  await page.waitForTimeout(400);
  expect(studio.read()).toBe(without);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await studio.saved(board());
});

test("Delete in Layers goes on with the next sibling", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(2);
  await studio.layers().nth(2).focus();
  await page.keyboard.press("Delete");
  await studio.saved(board(line("Beta") + line("Gamma")));
  await expect(studio.layers().nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(studio.layers().nth(2)).toBeFocused();
  await expect(studio.layers().nth(2)).toContainText("Beta");
  // Quickly, and past the last one, which must not reach the container.
  for (let i = 0; i < 3; i++) await page.keyboard.press("Delete");
  await studio.saved(
    board("").replace(/(<Stack gap=\{8\}>)\s+(<\/Stack>)/, "$1$2"),
  );
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(
    page.locator('[role="treeitem"][aria-selected="true"]'),
  ).toHaveCount(0);
});
