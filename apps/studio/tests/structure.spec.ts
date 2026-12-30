import { expect, profile, test } from "./studio";

const source = `import { Box, Stack, Text } from "@lesomnus/nox";
export default function Board() {
  return (
    <Stack gap={20} padding={20} width={400}>
      <Stack gap={8}>
        <Text>Alpha</Text>
        <Text>Beta</Text>
      </Stack>
      <Box padding={16}>
        <Text>Gamma</Text>
      </Box>
    </Stack>
  );
}
`;
const without = source.replace("        <Text>Beta</Text>\n", "");
const moved = without.replace(
  "        <Text>Gamma</Text>\n",
  "        <Text>Beta</Text>\n        <Text>Gamma</Text>\n",
);
test.use({ source });

test("dragging on the canvas moves an element to another container", async ({
  studio,
  page,
}) => {
  const from = await studio.center(studio.node(3));
  const gamma = await studio.box(studio.node(5));
  await studio.selectLayer(3);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(gamma.x + 2, gamma.y + 2, { steps: 8 });
  await expect(page.locator(".drop-target .name-tag")).toHaveText("Text → Box");
  // The app shows the result before the release.
  await expect(page.locator(".drop-slot")).toBeVisible();
  await expect(studio.node(1)).toHaveText("Alpha");
  expect(studio.read()).toBe(source);
  await page.mouse.up();
  await studio.saved(moved);
  // The selection follows the element to its new place.
  await expect(studio.layers().nth(4)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+z");
  await studio.saved(source);
});

test("dragging in Layers moves an element into another container", async ({
  studio,
  page,
}) => {
  const row = async (index: number, part: number) => {
    const box = (await studio.layers().nth(index).boundingBox())!;
    return { x: box.x + 80, y: box.y + box.height * part };
  };
  const from = await row(3, 0.5);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  const above = await row(5, 0.2);
  await page.mouse.move(above.x, above.y, { steps: 8 });
  await page.mouse.move(above.x + 1, above.y);
  await expect(studio.layers().nth(5)).toHaveAttribute("data-nest", "before");
  const box = await row(4, 0.5);
  await page.mouse.move(box.x, box.y, { steps: 4 });
  await expect(studio.layers().nth(4)).toHaveAttribute("data-nest", "inside");
  await page.mouse.move(above.x, above.y, { steps: 4 });
  await page.mouse.up();
  await studio.saved(moved);
  await expect(studio.layers().nth(4)).toHaveAttribute("aria-selected", "true");
});

test("duplicate, wrap and delete are one step each", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  await page.keyboard.press("Control+d");
  const copied = source.replace(
    "        <Text>Beta</Text>\n",
    "        <Text>Beta</Text>\n        <Text>Beta</Text>\n",
  );
  await studio.saved(copied);
  await expect(studio.layers().nth(4)).toHaveAttribute("aria-selected", "true");
  await expect(studio.layers().nth(4)).toBeFocused();
  await page.keyboard.press("Delete");
  await studio.saved(source);
  // Never the container, which another Delete would remove.
  await expect(studio.layers().nth(3)).toHaveAttribute("aria-selected", "true");

  await studio.selectLayer(3);
  await page.keyboard.press("Shift+A");
  const wrapped = source.replace(
    "        <Text>Beta</Text>\n",
    "        <Stack gap={8}>\n          <Text>Beta</Text>\n        </Stack>\n",
  );
  await studio.saved(wrapped);
  await expect(studio.layers()).toHaveCount(7);
  await expect(studio.layers().nth(3)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+z");
  await studio.saved(source);

  await studio.selectLayer(2);
  await page.getByRole("button", { name: "Layer actions" }).click();
  await page.getByRole("menuitem", { name: "Wrap in Box" }).click();
  await expect
    .poll(studio.read)
    .toContain('<Box padding="md">\n          <Text>Alpha');
});

test.describe("layers that code places", () => {
  test.use({
    source: profile.replace(
      "<Text>Designer</Text>",
      "{following && <Text>Designer</Text>}<Text>Lead</Text>",
    ),
  });
  test("take their condition along when they are deleted", async ({
    studio,
    page,
  }) => {
    const before = studio.read();
    await studio.selectLayer(3);
    await page.keyboard.press("Delete");
    await studio.saved(
      before.replace("{following && <Text>Designer</Text>}", ""),
    );
    await page.keyboard.press("Control+z");
    await studio.saved(before);
  });
});

test.describe("layers in other code", () => {
  test.use({
    source: profile.replace(
      "<Text>Designer</Text>",
      '{[<Text key="a">Designer</Text>]}<Text>Lead</Text>',
    ),
  });
  test("cannot be deleted", async ({ studio, page }) => {
    const before = studio.read();
    await studio.selectLayer(3);
    await page.keyboard.press("Delete");
    await expect(page.getByRole("status")).toContainText(
      "Code decides where this layer appears",
    );
    expect(studio.read()).toBe(before);
  });
});

test.describe("issues", () => {
  test.use({
    source: `import { Box, Button, Icon, Stack } from "@lesomnus/nox";
export default () => <Stack><Button><Icon name="add" /></Button></Stack>;`,
  });
  test("are counted and lead to the layer", async ({ studio, page }) => {
    await page.getByRole("button", { name: "2 Issues" }).click();
    await page
      .getByRole("button", { name: /icon-only button needs an aria-label/ })
      .click();
    await expect(studio.layers().nth(1)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const label = page.getByRole("textbox", {
      name: "Accessible label",
      exact: true,
    });
    await label.fill("Add");
    await label.press("Enter");
    await expect(
      page.getByRole("button", { name: /icon-only button/ }),
    ).toHaveCount(0);
    await expect(page.getByText("Box is imported but not used.")).toBeVisible();
    // One is no plural, in the bar below as well as in the panel.
    await expect(page.getByRole("tab", { name: /Issue/ })).toHaveText("1Issue");
    await expect(page.getByRole("button", { name: "1 Issue" })).toBeVisible();
  });
});
