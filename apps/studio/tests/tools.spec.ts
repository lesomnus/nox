import { alpha, board, line } from "./board";
import { expect, test } from "./studio";

test.use({ source: board() });
const row = (list: string) => board(list);

test("T inserts a text and types into it at once", async ({ studio, page }) => {
  await studio.selectLayer(3);
  // Without waiting for the canvas.
  await page.keyboard.type("tHello there");
  const editor = page.locator(".text-editor");
  await expect(editor).toHaveValue("Hello there");
  await expect(editor).toBeFocused();
  await page.keyboard.type("!");
  await page.keyboard.press("Escape");
  await studio.saved(
    row(alpha + line("Beta") + line("Hello there!") + line("Gamma")),
  );
  await expect(studio.layers().nth(4)).toHaveAttribute("aria-selected", "true");
});

test("F and R draw a container where the pointer is", async ({
  studio,
  page,
}) => {
  await page.keyboard.press("Control+0");
  const gamma = await studio.box(studio.node(4));
  await page.keyboard.press("f");
  const canvas = page.locator(".viewport");
  await expect(canvas).toHaveAttribute("data-tool", "Stack");
  await page.keyboard.press("Escape");
  await expect(canvas).not.toHaveAttribute("data-tool");
  await page.keyboard.press("f");
  const { x, y } = { x: gamma.x + 20, y: gamma.y + gamma.height - 2 };
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 120, y + 60, { steps: 4 });
  await expect(page.locator(".drawn .size-badge")).toHaveText("120 × 60");
  await expect(page.locator(".drop-target .name-tag")).toHaveText(
    "Stack → Stack",
  );
  await page.mouse.up();
  await studio.saved(
    board(
      alpha +
        line("Beta") +
        line("Gamma") +
        '        <Stack width={120} height={60} gap="sm" />\n',
    ),
  );
  await expect(canvas).not.toHaveAttribute("data-tool");
  await expect(studio.layers().nth(5)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+z");
  await studio.saved(board());

  // A click without a drag makes one of the usual size.
  const delta = await studio.box(studio.node(6));
  await page.keyboard.press("r");
  await page.mouse.click(delta.x + 5, delta.y + delta.height + 4);
  await expect
    .poll(studio.read)
    .toMatch(/<Text>Delta<\/Text>\s*<Box width=\{100\} height=\{100\} /);
});

test("Ctrl+G groups and Ctrl+Shift+G takes the group apart", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(2);
  await studio
    .layers()
    .nth(3)
    .click({ modifiers: ["Shift"] });
  await page.keyboard.press("Control+g");
  await expect
    .poll(studio.read)
    .toMatch(
      /<Stack gap=\{8\}>\s*<Stack gap=\{8\}>\s*<Text size="sm">Alpha<\/Text>\s*<Text>Beta<\/Text>\s*<\/Stack>\s*<Text>Gamma/,
    );
  await expect(studio.layers().nth(2)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+Shift+g");
  await studio.saved(board());
});

test("Ctrl+Shift+G right after Ctrl+G takes the new group apart", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(2);
  await studio
    .layers()
    .nth(3)
    .click({ modifiers: ["Shift"] });
  await page.keyboard.press("h");
  const steps = page.locator(".history-summary");
  await expect(
    page.getByRole("region", { name: "Saved changes" }),
  ).toBeVisible();
  // Faster than the canvas shows the group.
  await page.keyboard.press("Control+g");
  await page.keyboard.press("Control+Shift+g");
  // The file has the group for so short a time that a test can miss it.
  await expect(steps).toHaveCount(2);
  const grouped = /<Stack gap=\{8\}>\s*<Stack gap=\{8\}>\s*<Text size="sm">/;
  await studio.saved(board());
  // Both were done, and are a step each.
  await page.keyboard.press("Control+z");
  await expect.poll(studio.read).toMatch(grouped);
  await page.keyboard.press("Control+z");
  await studio.saved(board());
});

test("Alt+drag copies what is under the pointer, also unselected", async ({
  studio,
  page,
}) => {
  const from = await studio.center(studio.node(3));
  const gamma = await studio.box(studio.node(4));
  await studio.selectLayer(2);
  await page.mouse.move(from.x, from.y);
  await page.keyboard.down("Alt");
  await page.mouse.down();
  await page.mouse.move(from.x, gamma.y + gamma.height - 1, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await studio.saved(
    board(alpha + line("Beta") + line("Gamma") + line("Beta")),
  );
});

test("Alt only measures, and the help lists the tools", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  const { x, y } = await studio.center(studio.node(4));
  await page.keyboard.down("Alt");
  await page.mouse.move(x, y);
  await expect(page.locator(".distance")).not.toHaveCount(0);
  await expect(page.locator(".viewport")).not.toHaveAttribute("data-passing");
  await page.keyboard.up("Alt");
  await page.keyboard.press("?");
  const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  for (const text of [
    "Insert a text and type",
    "Draw a Stack",
    "Draw a Box",
    "Group in a Stack",
    "Drag a copy of the selection",
    "Measure distances",
    "Middle button",
  ])
    await expect(help).toContainText(text);
});

test("the middle button pans while designing", async ({ studio, page }) => {
  const art = page.locator(".art");
  const before = (await art.boundingBox())!;
  const { x, y } = await studio.center(studio.node(3));
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(x + 50, y + 30, { steps: 4 });
  await page.mouse.up({ button: "middle" });
  const after = (await art.boundingBox())!;
  expect(after.x - before.x).toBeCloseTo(50, 0);
  expect(after.y - before.y).toBeCloseTo(30, 0);
  await expect(studio.selection()).toHaveCount(0);
});

test("the middle button does not paste what is selected elsewhere", async ({
  studio,
  page,
}) => {
  // Linux pastes the text that was selected last, in whatever window.
  const search = page.getByRole("searchbox", { name: "Search layers" });
  await search.fill("Hi");
  await search.press("Shift+Home");
  await search.press("ArrowRight");
  await search.press("Escape");
  await search.fill("");
  await page.locator(".viewport").focus();
  const before = studio.read();
  const { x, y } = await studio.center(studio.node(3));
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(x + 50, y + 30, { steps: 4 });
  await page.mouse.up({ button: "middle" });
  // An edit after it would come second.
  await studio.selectLayer(5);
  await studio.field("padding").fill("20");
  await studio.field("padding").press("Enter");
  await studio.saved(before.replace("{16}", "{20}"));
});

const space = [
  {
    what: "a row with a token and its alignment",
    source: board().replace(
      "<Stack gap={8}>",
      '<Stack direction="row" align="center" gap="lg">',
    ),
    wrapper: '<Stack direction="row" align="center" gap="lg">',
  },
  {
    what: "a column without a gap",
    source: board().replace("<Stack gap={8}>", "<Stack>"),
    wrapper: "<Stack>",
  },
  {
    what: "a row whose free space is between the children",
    source: board().replace(
      "<Stack gap={8}>",
      '<Stack direction="row" justify="space-between" gap={8}>',
    ),
    wrapper: /<Stack direction="row" gap=\{[\d.]+\}>/,
  },
];
for (const { what, source, wrapper } of space)
  test.describe(what, () => {
    test.use({ source });
    test("stays where it is when a part of it is grouped", async ({
      studio,
      page,
    }) => {
      const texts = ["Alpha", "Beta", "Gamma"].map((text) =>
        studio.screen().getByText(text),
      );
      const places = () => Promise.all(texts.map((t) => studio.box(t)));
      const before = await places();
      await studio.selectLayer(2);
      await studio
        .layers()
        .nth(3)
        .click({ modifiers: ["Shift"] });
      await page.keyboard.press("Control+g");
      await expect.poll(studio.read).not.toBe(source);
      const [, , group] = studio.read().match(/<Stack[^>]*>/g)!;
      if (typeof wrapper === "string") expect(group).toBe(wrapper);
      else expect(group).toMatch(wrapper);
      await expect(studio.node(2)).toHaveText("AlphaBeta");
      const after = await places();
      after.forEach((box, i) => {
        expect(box.x).toBeCloseTo(before[i].x, 0);
        expect(box.y).toBeCloseTo(before[i].y, 0);
      });
      await page.keyboard.press("Control+Shift+g");
      await studio.saved(source);
    });
  });
