import { expect, profile, test } from "./studio";

const button = '<Button type="button">Button</Button>';

test("a component dragged onto the canvas lands in the marked container", async ({
  studio,
  page,
}) => {
  await page.getByRole("tab", { name: "Components" }).click();
  await expect(studio.button("Insert Layer item")).toBeDisabled();
  await expect(studio.button("Insert Layer item")).toHaveAttribute(
    "title",
    "LayerItem belongs directly inside Layer. Add that first.",
  );
  await studio.button("Insert Button").scrollIntoViewIfNeeded();
  const item = await studio.center(studio.button("Insert Button"));
  const target = await studio.box(studio.node(1));
  await page.mouse.move(item.x, item.y);
  await page.mouse.down();
  await page.mouse.move(target.x + 200, target.y + 8, { steps: 8 });
  await page.mouse.move(target.x + 201, target.y + 8);
  await expect(page.locator(".drop-target .name-tag")).toHaveText(
    "Button → Stack",
  );
  const marked = (await page.locator(".drop-target").boundingBox())!;
  expect(marked.y).toBeCloseTo(target.y, 0);
  expect(studio.read()).toBe(profile);
  await page.mouse.up();
  await studio.saved(
    // One line has no room for both.
    profile.replace(
      "<Text>{name}</Text></Stack>",
      `\n      <Text>{name}</Text>\n      ${button}\n    </Stack>`,
    ),
  );
  await expect(page.locator(".drop-target")).toHaveCount(0);
  // The new element is selected.
  await page.getByRole("tab", { name: "Layers" }).click();
  await expect(studio.layers().nth(3)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+z");
  await studio.saved(profile);
});

test("quick insert adds next to the selection", async ({ studio, page }) => {
  // Text cannot contain components, so its parent receives the new one.
  await studio.selectLayer(3);
  await page.keyboard.press("/");
  await expect(
    page.getByRole("dialog", { name: "Insert into Stack" }),
  ).toBeVisible();
  await page.getByRole("combobox", { name: "Find a component" }).fill("action");
  await page.keyboard.press("Enter");
  const added = profile.replace(
    "<Text>Designer</Text>",
    '<Text>Designer</Text>\n    <Button type="button">Button</Button>',
  );
  await studio.saved(added);
  await expect(studio.layers()).toHaveCount(6);
  await expect(studio.layers().nth(4)).toHaveAttribute("aria-selected", "true");
});

test("quick insert gives the page back at once", async ({ studio, page }) => {
  await studio.selectLayer(0);
  await page.keyboard.press("/");
  const find = page.getByRole("combobox", { name: "Find a component" });
  await find.fill("Text");
  // Nothing behind a modal dialog gets a click, also while it fades out.
  const modal = await find.evaluate(async (input) => {
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    return document.querySelectorAll("dialog:modal").length;
  });
  expect(modal).toBe(0);
  await expect.poll(studio.read).not.toBe(profile);
});

test("an anchored item can be added to a Layer and offset by dragging", async ({
  studio,
  page,
}) => {
  const layered = `import { Layer, LayerItem, Text } from "@lesomnus/nox";
export default function Card(){return <Layer height={200}><LayerItem anchor="bottom-right" x={10} y={10}><Text>Badge</Text></LayerItem></Layer>}`;
  await studio.writeOutside(layered);
  await expect(studio.layers()).toHaveCount(3);
  await studio.selectLayer(1);
  const badge = await studio.center(studio.node(1));
  await page.mouse.move(badge.x, badge.y);
  await page.mouse.down();
  await page.mouse.move(badge.x - 15, badge.y - 25, { steps: 5 });
  await expect(studio.node(1)).toHaveCSS("right", "25px");
  await page.mouse.up();
  await studio.saved(layered.replace("x={10} y={10}", "x={25} y={35}"));
  await page.keyboard.press("Control+z");
  await studio.saved(layered);
  // The file is saved before the canvas shows it, and a drag starts from what is shown.
  await expect(studio.node(1)).toHaveCSS("right", "10px");
  // An item may hang outside its Layer.
  await page.mouse.move(badge.x, badge.y);
  await page.mouse.down();
  await page.mouse.move(badge.x + 14, badge.y, { steps: 5 });
  await expect(studio.node(1)).toHaveCSS("right", "-4px");
  await page.mouse.up();
  await studio.saved(layered.replace("x={10}", "x={-4}"));
});

test.describe("a screen that is one button", () => {
  test.use({
    source: `import { Section, Text } from "@lesomnus/nox";
export default () => <Section as="button"><Text>Open</Text></Section>;`,
  });
  test("refuses controls and names the reason", async ({ studio, page }) => {
    await page.getByRole("tab", { name: "Components" }).click();
    await expect(studio.button("Insert Switch")).toBeDisabled();
    await expect(studio.button("Insert Row")).toBeEnabled();
    await expect(studio.button("Insert Switch")).toHaveAttribute("title", /./);
  });
});

test("a container refuses what does not belong in it", async ({
  studio,
  page,
}) => {
  await studio.writeOutside(`import { Dialog, DialogBody, Layer, Stack, Text } from "@lesomnus/nox";
export default () => <Stack gap={20}><Layer height={80}></Layer><Text>End</Text></Stack>;`);
  await expect(studio.layers()).toHaveCount(3);
  await page.getByRole("tab", { name: "Components" }).click();
  const item = await studio.center(studio.button("Insert Layer item"));
  const end = await studio.center(studio.node(2));
  await page.mouse.move(item.x, item.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await page.mouse.move(end.x + 1, end.y);
  const tag = page.locator('.drop-target[data-refused="true"] .name-tag');
  await expect(tag).toContainText("LayerItem");
  const before = studio.read();
  await page.mouse.up();
  await expect(tag).toHaveCount(0);
  expect(studio.read()).toBe(before);
});
