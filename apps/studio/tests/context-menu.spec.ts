import { board, line } from "./board";
import { expect, test } from "./studio";

test.use({ source: board() });

test("a right click selects and offers what fits the layer", async ({
  studio,
  page,
}) => {
  const item = (name: string) =>
    page.getByRole("menuitem", { name, exact: false });
  await studio.selectLayer(2);
  const at = await studio.center(studio.node(3));
  await page.mouse.click(at.x, at.y, { button: "right" });
  await expect(studio.layers().nth(3)).toHaveAttribute("aria-selected", "true");
  await expect(item("Unwrap")).toBeDisabled();
  await item("Move up").click();
  const moved = line("Beta") + line("Alpha", ' size="sm"') + line("Gamma");
  await studio.saved(board(moved));
  await expect(page.getByRole("menu")).toHaveCount(0);

  await studio.layers().nth(1).click({ button: "right" });
  await item("Unwrap").click();
  const flat = board(moved)
    .replace("      <Stack gap={8}>\n", "")
    .replace(line("Gamma") + "      </Stack>\n", line("Gamma"))
    .replace(/^ {8}(<Text.*(?:Alpha|Beta|Gamma))/gm, "      $1");
  await studio.saved(flat);
  await expect(
    page.locator('[role="treeitem"][aria-selected="true"]'),
  ).toHaveCount(3);
  await page.keyboard.press("Control+z");
  await studio.saved(board(moved));

  await studio.layers().nth(3).click({ button: "right" });
  await item("Select parent").click();
  await expect(studio.layers().nth(1)).toHaveAttribute("aria-selected", "true");
  await studio.layers().nth(3).click({ button: "right" });
  await item("Go to source line").click();
  await expect(page.locator('[data-selected="true"]').first()).toContainText(
    "Alpha",
  );
});

test("a container changes to another kind and keeps what both have", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  await page.getByRole("button", { name: "Change component" }).click();
  await page.getByRole("menuitem", { name: "Change to Grid" }).click();
  const grid = board(undefined, undefined, "Box, Stack, Text, Grid")
    .replace("<Stack gap={8}>", "<Grid gap={8}>")
    .replace(line("Gamma") + "      </Stack>", line("Gamma") + "      </Grid>");
  await studio.saved(grid);
  await expect(studio.layers().nth(1)).toContainText("Grid");
  await expect(studio.layers().nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+z");
  await studio.saved(board());
});
