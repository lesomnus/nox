import { alpha, board, line } from "./board";
import { expect, test } from "./studio";

test.use({ source: board() });

test("Enter goes to all children and Shift+Enter back to the parent", async ({
  studio,
  page,
}) => {
  const selected = page.locator('[role="treeitem"][aria-selected="true"]');
  await studio.selectLayer(1);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Enter");
  await expect(selected).toHaveCount(3);
  await page.keyboard.press("Shift+Enter");
  await expect(selected).toHaveCount(1);
  await expect(studio.layers().nth(1)).toHaveAttribute("aria-selected", "true");
});

test("Ctrl with brackets moves one place, also for a group", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(2);
  await page.keyboard.press("Control+BracketRight");
  await studio.saved(board(line("Beta") + alpha + line("Gamma")));
  await studio
    .layers()
    .nth(2)
    .click({ modifiers: ["Control"] });
  await page.keyboard.press("Control+BracketRight");
  await studio.saved(board(line("Gamma") + line("Beta") + alpha));
  await page.keyboard.press("Control+BracketLeft");
  await studio.saved(board(line("Beta") + alpha + line("Gamma")));
});

test("the interface hides without moving the screen", async ({
  studio,
  page,
}) => {
  const before = (await studio.node(0).boundingBox())!;
  await page.keyboard.press("Control+Backslash");
  await expect(page.locator(".studio-top")).toHaveCount(0);
  await expect(studio.layers()).toHaveCount(0);
  const bare = (await studio.node(0).boundingBox())!;
  expect(bare.x).toBeCloseTo(before.x, 0);
  expect(bare.y).toBeCloseTo(before.y, 0);
  await page.keyboard.press("Control+Backslash");
  await expect(studio.layers()).toHaveCount(7);
  const after = (await studio.node(0).boundingBox())!;
  expect(after.x).toBeCloseTo(before.x, 0);
});

test("quick actions run commands and insert components", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  await page.keyboard.press("Control+Slash");
  const search = page.getByRole("combobox", { name: "Find an action" });
  await search.fill("wrap in box");
  await search.press("Enter");
  await studio.saved(
    board(
      alpha +
        "        <Box padding={12}>\n          <Text>Beta</Text>\n        </Box>\n" +
        line("Gamma"),
    ),
  );
  await page.keyboard.press("Control+z");
  await studio.saved(board());
  await studio.selectLayer(6);
  await page.keyboard.press("Control+Slash");
  await search.fill("insert divider");
  await search.press("Enter");
  await studio.saved(
    board(
      undefined,
      line("Delta") + "        <Divider />\n",
      "Box, Stack, Text, Divider",
    ),
  );
  await page.keyboard.press("Control+Slash");
  await search.fill("open ");
  await expect(page.getByRole("option", { name: /^Open / })).not.toHaveCount(0);
});
