import { expect, test } from "./studio";

test("hover names an element and click, double click and keys walk the tree", async ({
  studio,
  page,
}) => {
  const selected = () =>
    page.locator('[role="treeitem"][aria-selected="true"]');
  await expect(selected()).toHaveCount(0);
  const name = await studio.center(
    studio.screen().getByText("Lin Park", { exact: true }),
  );
  await page.mouse.move(name.x, name.y);
  await expect(page.locator(".hover .name-tag")).toHaveText("Stack");
  // Hovering the canvas marks the same layer in the tree.
  await expect(studio.layers().nth(1)).toHaveAttribute("data-hovered", "true");
  await page.mouse.click(name.x, name.y);
  await expect(studio.layers().nth(1)).toHaveAttribute("aria-selected", "true");
  await page.mouse.dblclick(name.x, name.y);
  await expect(studio.layers().nth(2)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(studio.layers().nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Tab");
  await expect(studio.layers().nth(3)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Shift+Tab");
  await expect(studio.layers().nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(studio.layers().nth(2)).toHaveAttribute("aria-selected", "true");
  const canvas = (await page.locator(".viewport").boundingBox())!;
  await page.mouse.click(canvas.x + 20, canvas.y + 20);
  await expect(selected()).toHaveCount(0);
  await expect(studio.selection()).toHaveCount(0);
  await page.keyboard.down("Control");
  await page.mouse.click(name.x, name.y);
  await page.keyboard.up("Control");
  await expect(studio.layers().nth(2)).toHaveAttribute("aria-selected", "true");
});

test("overlays match the element at any zoom without entering the screen", async ({
  studio,
  page,
}) => {
  const markup = () => studio.screen().locator("body").innerHTML();
  const before = await markup();
  await studio.selectLayer(3);
  for (const key of ["Shift+Digit2", "Control+0", "Control+Minus"]) {
    await page.keyboard.press(key);
    const node = await studio.box(studio.node(3));
    const box = (await studio.selection().boundingBox())!;
    for (const side of ["x", "y", "width", "height"] as const)
      expect(box[side]).toBeCloseTo(node[side], 0);
    await expect(page.locator(".size-badge")).toHaveText(/^372 × \d+$/);
  }
  expect(await markup()).toBe(before);
});

test("Alt measures the distance to the hovered element", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  const button = await studio.center(studio.node(4));
  await page.keyboard.down("Alt");
  await page.mouse.move(button.x, button.y);
  await expect(page.locator(".distance")).toHaveText("16");
  await page.keyboard.up("Alt");
  await expect(page.locator(".distance")).toHaveCount(0);
});

test("the layer tree filters, collapses and follows the keyboard", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await page.keyboard.press("ArrowDown");
  await expect(studio.layers().nth(1)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(studio.layers()).toHaveCount(4);
  await page.keyboard.press("ArrowRight");
  await expect(studio.layers()).toHaveCount(5);
  await page.getByLabel("Search layers").fill("design");
  await expect(studio.layers()).toHaveCount(2);
  await expect(studio.layers().last()).toContainText("Designer");
});

test.describe("in a list", () => {
  test.use({
    source: `import { Box, Stack, Text } from "@lesomnus/nox";

export default function Tags() {
  return (
    <Stack gap={20} padding={20} width={400}>
      {["One", "Two", "Three", "Four"].map((name) => (
        <Box key={name} padding={12}>
          <Text>{name}</Text>
          <Text>Tag</Text>
        </Box>
      ))}
    </Stack>
  );
}
`,
  });
  test("the keyboard stays in the item that was selected", async ({
    studio,
    page,
  }) => {
    const text = studio.screen().getByText("Four");
    const item = text.locator("..");
    const top = async (of: { boundingBox(): Promise<{ y: number } | null> }) =>
      Math.round((await of.boundingBox())!.y);
    const on = (of: typeof text) =>
      expect
        .poll(async () =>
          Math.abs((await top(studio.selection())) - (await top(of))),
        )
        .toBeLessThanOrEqual(2);
    await studio.click(text, { modifiers: ["ControlOrMeta"] });
    await on(text);
    await page.keyboard.press("Tab");
    await on(item.getByText("Tag"));
    await page.keyboard.press("Escape");
    await on(item);
  });
});
