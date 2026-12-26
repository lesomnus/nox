import { expect, laidOut, profile, test } from "./studio";

test("gap and padding regions drag to a new value", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await expect(page.locator('.spacing[data-kind="gap"]')).toHaveCount(2);
  await studio.dragBy(studio.button("Gap 1"), 0, 12);
  await expect(studio.node(0)).toHaveCSS("gap", "28px");
  await expect(page.locator(".pointer-badge")).toHaveText("28");
  await expect(studio.field("gap")).toHaveValue("28");
  expect(studio.read()).toBe(profile);
  await page.mouse.up();
  const gapped = profile.replace("gap={16}", "gap={28}");
  await studio.saved(gapped);
  // Dragging the right padding inwards makes it larger.
  await studio.dragBy(studio.button("Padding right"), -8, 0);
  await page.mouse.up();
  await studio.saved(gapped.replace("padding={24}", "padding={32}"));
  await page.keyboard.press("Control+z");
  await studio.saved(gapped);
  await page.keyboard.press("Control+z");
  await studio.saved(profile);
});

test("Escape cancels a gap drag", async ({ studio, page }) => {
  await studio.selectLayer(0);
  await studio.dragBy(studio.button("Gap 1"), 0, 12);
  await expect(studio.node(0)).toHaveCSS("gap", "28px");
  await page.keyboard.press("Escape");
  await expect(studio.node(0)).toHaveCSS("gap", "16px");
  await page.mouse.up();
  expect(studio.read()).toBe(profile);
});

test.describe("tokens", () => {
  const source = profile.replace("gap={16}", 'gap="sm"');
  test.use({ source });
  test("a dragged token moves to the nearest token", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(0);
    await studio.dragBy(studio.button("Gap 1"), 0, 9);
    await expect(page.locator(".pointer-badge")).toHaveText("lg · 16");
    await page.mouse.up();
    await studio.saved(source.replace('"sm"', '"lg"'));
  });
});

test("padding is set for all sides, per axis or per side", async ({
  studio,
  page,
}) => {
  test.setTimeout(90_000);
  const sides = page.getByRole("radiogroup", { name: "Padding sides" });
  const mode = (name: string) => sides.getByRole("radio", { name });
  const set = async (name: string, value: string) => {
    await studio.field(name).fill(value);
    await studio.field(name).press("Enter");
  };
  await studio.selectLayer(0);
  await expect(mode("All sides")).toBeChecked();
  await expect(studio.field("padding")).toHaveValue("24");

  // Showing more fields changes nothing, and empty ones tell what applies.
  await mode("Each side").check({ force: true });
  await expect(studio.field("padding")).toHaveCount(0);
  await expect(studio.field("paddingLeft")).toHaveAttribute(
    "placeholder",
    "24",
  );
  expect(studio.read()).toBe(profile);
  await set("paddingLeft", "40");
  await studio.saved(
    laidOut(
      "width={420}",
      "gap={16}",
      "padding={24}",
      "paddingLeft={40}",
      'background="#232427"',
    ),
  );
  await expect(studio.node(0)).toHaveCSS("padding", "24px 24px 24px 40px");

  // The region on the canvas changes the property that decides about its side.
  await studio.dragBy(studio.button("Padding left"), 8, 0);
  await page.mouse.up();
  await expect(studio.node(0)).toHaveCSS("padding", "24px 24px 24px 48px");
  await expect.poll(studio.read).toContain("padding={24}");
  await expect.poll(studio.read).toContain("paddingLeft={48}");

  // Fewer fields write what they show, as one step.
  await mode("Horizontal and vertical").check({ force: true });
  await expect.poll(studio.read).toMatch(/paddingX=\{48\}\s+paddingY=\{24\}/);
  await expect(studio.node(0)).toHaveCSS("padding", "24px 48px");
  await mode("All sides").check({ force: true });
  await studio.saved(
    laidOut('width={420} gap={16} padding={48} background="#232427"'),
  );
  await page.keyboard.press("Control+z");
  await expect(mode("Horizontal and vertical")).toBeChecked();
  await expect(studio.node(0)).toHaveCSS("padding", "24px 48px");
});

/** A screen with one element to drag in, and what the file says about it. */
const boxed = (
  tag: string,
) => `import { Box, Stack, Text } from "@lesomnus/nox";
export default function Screen() {
  return (
    <Stack width={420} padding={24}>
      ${tag}
    </Stack>
  );
}
`;
/** From the value on the screen, and only on the side that is dragged. */
test.describe("the padding of a shorthand", () => {
  const box = (attributes: string) =>
    `<Box ${attributes}><Text>Hello</Text></Box>`;
  const div = (attributes: string) => `<div ${attributes}>Hello there</div>`;
  for (const [name, before, handle, by, after] of [
    [
      "a property",
      box('padding="8px 24px"'),
      ...["Padding left", 2],
      box('padding="8px 26px"'),
    ],
    [
      "a style",
      div('style={{ padding: "14px 30px" }}'),
      ...["Padding top", 9],
      div('style={{ padding: "23px 30px" }}'),
    ],
    [
      "four sides",
      div('style={{ padding: "14px 30px 15px 31px" }}'),
      ...["Padding right", 9],
      div('style={{ padding: "14px 39px 15px 31px" }}'),
    ],
    [
      "the style of a component",
      box('style={{ padding: "14px 30px" }}'),
      ...["Padding left", 9],
      box('style={{ padding: "14px 39px" }}'),
    ],
    [
      "a unit that depends on the element",
      div('style={{ fontSize: 10, padding: "2em 3em" }}'),
      ...["Padding left", 9],
      div('style={{ fontSize: 10, padding: "2em 39px" }}'),
    ],
  ] as [string, string, string, number, string][])
    test.describe(name, () => {
      test.use({ source: boxed(before) });
      test(`drags one side of ${name}`, async ({ studio, page }) => {
        await studio.selectLayer(1);
        const sideways = /left|right/.test(handle);
        const sign = /right|bottom/.test(handle) ? -1 : 1;
        await page.keyboard.down("Control");
        await studio.dragBy(
          studio.button(handle),
          sideways ? sign * by : 0,
          sideways ? 0 : sign * by,
        );
        await page.mouse.up();
        await page.keyboard.up("Control");
        await studio.saved(boxed(after));
      });
    });
});

test.describe("a gap with two values", () => {
  const stack = (gap: string) =>
    boxed(
      `<Stack style={{ gap: "${gap}" }}>
        <Text>One</Text>
        <Text>Two</Text>
      </Stack>`,
    );
  test.use({ source: stack("30px 10px") });
  test("keeps the one that is not dragged", async ({ studio, page }) => {
    await studio.selectLayer(1);
    await page.keyboard.down("Control");
    await studio.dragBy(studio.button("Gap 1"), 0, 9);
    await page.mouse.up();
    await page.keyboard.up("Control");
    await studio.saved(stack("39px 10px"));
  });
});

test.describe("in the inspector", () => {
  const box = (value: string) =>
    boxed(`<Box padding="${value}"><Text>Hello</Text></Box>`);
  test.use({ source: box("8px 24px") });
  test("a padding with two values has two fields", async ({ studio, page }) => {
    await studio.selectLayer(1);
    await expect(studio.field("paddingX")).toHaveValue("24");
    await expect(studio.field("paddingY")).toHaveValue("8");
    await studio.field("paddingX").fill("26");
    await studio.field("paddingX").press("Enter");
    await studio.saved(box("8px 26px"));
    await studio.field("paddingY").press("ArrowUp");
    await studio.field("paddingY").press("Enter");
    await studio.saved(box("9px 26px"));
    await page
      .getByRole("radiogroup", { name: "Padding sides" })
      .getByRole("radio", { name: "Each side" })
      .check({ force: true });
    await studio.field("paddingLeft").fill("30");
    await studio.field("paddingLeft").press("Enter");
    await studio.saved(box("9px 26px 9px 30px"));
  });
});
test.describe("in the inspector of HTML", () => {
  const div = (value: string) =>
    boxed(`<div style={{ padding: "${value}" }}>Hello there</div>`);
  test.use({ source: div("4px 20px") });
  test("a step and a scrub change every value by as much", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(1);
    await studio.field("padding").press("ArrowUp");
    await studio.field("padding").press("Enter");
    await studio.saved(div("5px 21px"));
    await studio.dragBy(page.locator("label", { hasText: /^Padding$/ }), 10, 0);
    await page.mouse.up();
    await studio.saved(div("15px 31px"));
  });
});
