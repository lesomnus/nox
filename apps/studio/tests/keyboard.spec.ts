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
  const before = await studio.box(studio.node(0));
  await page.keyboard.press("Control+Backslash");
  await expect(page.locator(".studio-top")).toHaveCount(0);
  await expect(studio.layers()).toHaveCount(0);
  const bare = await studio.box(studio.node(0));
  expect(bare.x).toBeCloseTo(before.x, 0);
  expect(bare.y).toBeCloseTo(before.y, 0);
  await page.keyboard.press("Control+Backslash");
  await expect(studio.layers()).toHaveCount(7);
  const after = await studio.box(studio.node(0));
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
        '        <Box padding="md">\n          <Text>Beta</Text>\n        </Box>\n' +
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

test("quick actions have what the menus and the shortcuts have", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  const search = page.getByRole("combobox", { name: "Find an action" });
  const options = page.getByRole("option");
  await page.keyboard.press("Control+Slash");
  await expect(options.first()).toBeVisible();
  const ids = await options.evaluateAll((all) => all.map((o) => o.id));
  expect(new Set(ids).size).toBe(ids.length);
  for (const [query, name] of [
    ["theme", "Studio theme: Dark"],
    ["dark", "Screen theme: Dark"],
    ["light", "Studio theme: Light"],
    ["history", "Show history"],
    ["issues", "Show issues"],
    ["code", "Show code"],
    ["assistant", "Ask the assistant"],
    ["zoom in", "Zoom in"],
    ["320", "Frame width: 320 px"],
    ["draw", "Draw a Stack"],
    ["siblings", "Select all siblings"],
    ["properties", "Show properties"],
  ]) {
    await search.fill(query);
    await expect(page.getByRole("option", { name, exact: true })).toBeVisible();
  }
  await search.fill("screen theme dark");
  await search.press("Enter");
  await expect(studio.screen().locator("html")).toHaveAttribute(
    "data-theme",
    "dark",
  );
  await page.keyboard.press("Control+Slash");
  await search.fill("history");
  await search.press("Enter");
  await expect(page.getByRole("button", { name: "History" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("Enter in Layers types into a text on the canvas, and selects the children of a container", async ({
  studio,
  page,
}) => {
  const selected = page.locator('[role="treeitem"][aria-selected="true"]');
  await studio.selectLayer(1);
  await page.keyboard.press("Enter");
  await expect(selected).toHaveCount(3);
  // The keyboard stays in the tree, so this goes back.
  await expect(selected.last()).toBeFocused();
  await page.keyboard.press("Shift+Enter");
  await expect(selected).toHaveCount(1);
  await expect(studio.layers().nth(1)).toHaveAttribute("aria-selected", "true");

  await studio.selectLayer(3);
  await page.keyboard.press("Enter");
  const editor = page.locator(".text-editor");
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue("Beta");
  await page.keyboard.type("Second");
  await page.keyboard.press("Enter");
  await studio.saved(board(alpha + line("Second") + line("Gamma")));
  await expect(editor).toHaveCount(0);
});

test("the list of shortcuts has those for itself, redo and zoom, and they work", async ({
  studio,
  page,
}) => {
  await page.locator(".viewport").focus();
  await page.keyboard.press("?");
  const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  const keysOf = (action: string) =>
    help
      .locator("dl > div")
      .filter({ has: page.getByText(action, { exact: true }) })
      .locator("dd");
  await expect(keysOf("Show this list")).toHaveText("?");
  await expect(keysOf("Redo")).toHaveText([/ShiftZ$/, /Y$/]);
  await expect(keysOf("Zoom in")).toHaveText(/=$/);
  await expect(keysOf("Zoom out")).toHaveText(/-$/);
  await page.keyboard.press("Escape");
  await expect(help).toHaveCount(0);

  const zoom = page.getByRole("button", { name: /^Zoom \d+%$/ });
  await page.keyboard.press("Control+0");
  await expect(zoom).toHaveText("100%");
  await page.keyboard.press("Control+=");
  await expect(zoom).toHaveText("150%");
  await page.keyboard.press("Control+-");
  await page.keyboard.press("Control+-");
  await expect(zoom).toHaveText("75%");

  await studio.selectLayer(3);
  await page.keyboard.press("Backspace");
  const without = board(alpha + line("Gamma"));
  await studio.saved(without);
  await page.keyboard.press("Control+z");
  await studio.saved(board());
  await page.keyboard.press("Control+y");
  await studio.saved(without);
});
