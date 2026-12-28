import { expect, profile, test } from "./studio";

test("previews a number, saves only the literal and undoes one step", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  const gap = studio.field("gap");
  const card = studio.node(0);
  await gap.fill("12");
  await expect(card).toHaveCSS("gap", "12px");
  expect(studio.read()).toBe(profile);
  await gap.press("Escape");
  await expect(card).toHaveCSS("gap", "16px");
  await gap.fill("12");
  await gap.press("Enter");
  const edited = profile.replace("gap={16}", "gap={12}");
  await studio.saved(edited);
  await expect(card).toHaveCSS("gap", "12px");
  await studio.button("Undo").click();
  await studio.saved(profile);
  await expect(gap).toHaveValue("16");
  await page.keyboard.press("Control+Shift+z");
  await studio.saved(edited);
  await expect(gap).toHaveValue("12");
});

test("arrow keys and label scrubbing change numbers", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  const padding = studio.field("padding");
  await padding.press("ArrowUp");
  await padding.press("Shift+ArrowUp");
  await expect(padding).toHaveValue("35");
  await expect(studio.node(0)).toHaveCSS("padding", "35px");
  expect(studio.read()).toBe(profile);
  await padding.press("Enter");
  const padded = profile.replace("padding={24}", "padding={35}");
  await studio.saved(padded);
  await studio.dragBy(page.getByText("Gap", { exact: true }), 9, 0);
  await expect(studio.node(0)).toHaveCSS("gap", "25px");
  expect(studio.read()).toBe(padded);
  await page.mouse.up();
  await studio.saved(padded.replace("gap={16}", "gap={25}"));
  await page.keyboard.press("Control+z");
  await studio.saved(padded);
});

test("typing in two fields in a row keeps both edits", async ({ studio }) => {
  await studio.selectLayer(0);
  await studio.field("gap").fill("10");
  await studio.field("padding").fill("30");
  await studio.field("padding").press("Enter");
  await studio.saved(
    profile
      .replace("gap={16}", "gap={10}")
      .replace("padding={24}", "padding={30}"),
  );
});

test.describe("tokens", () => {
  const source = profile.replace("gap={16}", 'gap="sm"');
  test.use({ source });
  test("stay tokens until a pixel value is chosen", async ({ studio }) => {
    await studio.selectLayer(0);
    const gap = studio.field("gap");
    const unit = studio.page.getByRole("combobox", { name: "gap unit" });
    await expect(gap).toHaveValue("8");
    await expect(unit).toContainText("sm");
    await gap.press("ArrowUp");
    await studio.saved(source.replace('"sm"', '"md"'));
    await expect(gap).toHaveValue("12");
    await studio.choose("gap unit", "px");
    await studio.saved(source.replace('"sm"', "{12}"));
  });
});

test.describe("a default with a fraction", () => {
  test.use({
    types: true,
    source: `import { Meter } from "./meter";

export default () => <Meter />;
`,
    files: {
      "meter.tsx":
        "export function Meter({ ratio = 0.5 }: { ratio?: number }) {\n  return <p>{ratio}</p>;\n}\n",
    },
  });
  test("keeps it with the arrow keys", async ({ studio }) => {
    await studio.selectLayer(0);
    const ratio = studio.field("ratio");
    await ratio.press("ArrowUp");
    await expect(ratio).toHaveValue("1.5");
    await ratio.press("ArrowUp");
    await expect(ratio).toHaveValue("2.5");
  });
});
