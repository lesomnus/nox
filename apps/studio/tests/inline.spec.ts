import { alpha, board, line } from "./board";
import { expect, test } from "./studio";

test.describe("on the canvas", () => {
  test.use({ source: board() });
  test("a plus between siblings inserts at that place", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(1);
    await expect(page.locator(".insert-slot")).toHaveCount(4);
    await studio.button("Insert into Stack at position 2").click();
    await page
      .getByRole("combobox", { name: "Find a component" })
      .fill("divider");
    await page.keyboard.press("Enter");
    await studio.saved(
      board(
        alpha + "        <Divider />\n" + line("Beta") + line("Gamma"),
        undefined,
        "Box, Stack, Text, Divider",
      ),
    );
    await expect(studio.layers().nth(3)).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

test.describe("an empty container", () => {
  test.use({
    source: `import { Grid, Stack } from "@lesomnus/nox";
export default () => <Stack gap={8} padding={20}><Grid></Grid></Stack>;
`,
  });
  test("offers what it can hold", async ({ studio, page }) => {
    await studio.selectLayer(1);
    await studio.button("Add to empty Grid").click();
    await expect(
      page.getByRole("heading", { name: "Insert into Grid" }),
    ).toBeVisible();
    const search = page.getByRole("combobox", { name: "Find a component" });
    await search.fill("grid item");
    await page
      .getByRole("option", { name: /Grid ?item/i })
      .first()
      .click();
    await expect.poll(studio.read).toMatch(/<Grid>\s*<GridItem/);
  });
});

test.describe("text of other properties", () => {
  test.use({
    source: `import { FormField, Stack, Text } from "@lesomnus/nox";
export default () => <Stack padding={20}><FormField label="Team"><Text>None</Text></FormField></Stack>;
`,
  });
  test("is edited where it is shown", async ({ studio, page }) => {
    const title = await studio.center(
      page.locator(".art").getByText("Team", { exact: true }),
    );
    await page.mouse.click(title.x, title.y);
    await page.mouse.dblclick(title.x, title.y);
    const editor = page.locator(".text-editor");
    await expect(editor).toHaveValue("Team");
    await editor.fill("People");
    await editor.press("Enter");
    await expect.poll(studio.read).toContain('label="People"');
  });
});
