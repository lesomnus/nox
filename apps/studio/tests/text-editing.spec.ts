import type { Page } from "@playwright/test";
import { alpha, board, line } from "./board";
import { expect, test, type Studio } from "./studio";

test.use({
  source: board(),
  permissions: ["clipboard-read", "clipboard-write"],
});
const editor = (page: Page) => page.locator(".text-editor");
const selected = (page: Page) =>
  page.locator('[role="treeitem"][aria-selected="true"]');
/** Select a text on the canvas and type over it. */
async function type(studio: Studio, index: number, text: string) {
  await studio.click(studio.node(index), { modifiers: ["ControlOrMeta"] });
  await studio.page.keyboard.press("Enter");
  await expect(editor(studio.page)).toBeFocused();
  await studio.page.keyboard.type(text);
}

test("typing goes on while something else in the file changes", async ({
  studio,
  page,
}) => {
  await type(studio, 3, "Second!");
  // Another layer above gives this one another ID.
  const outside = board(line("New") + alpha + line("Beta") + line("Gamma"));
  await studio.writeOutside(outside);
  await expect(studio.layers()).toHaveCount(8);
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveValue("Second!");
  await page.keyboard.press("Backspace");
  await page.keyboard.type(" one");
  await expect
    .poll(async () => {
      const own = await studio.box(studio.node(4));
      return Math.abs((await editor(page).boundingBox())!.y - own.y);
    })
    .toBeLessThan(1);
  await page.keyboard.press("Enter");
  await studio.saved(outside.replace("Beta", "Second one"));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(studio.layers()).toHaveCount(8);
});

test("a text that somebody else changed asks which one to keep", async ({
  studio,
  page,
}) => {
  await type(studio, 3, "Mine");
  const theirs = board(alpha + line("Theirs") + line("Gamma"));
  await studio.writeOutside(theirs);
  const notice = page.locator(".text-lost");
  await expect(notice).toContainText("changed this text to “Theirs”");
  await expect(editor(page)).toHaveValue("Mine");
  // Neither a key nor a click elsewhere throws it away.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await studio.selectLayer(2);
  await expect(editor(page)).toHaveValue("Mine");
  expect(studio.read()).toBe(theirs);
  await studio.button("Copy mine").click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "Mine",
  );
  await studio.button("Use mine").click();
  await studio.saved(board(alpha + line("Mine") + line("Gamma")));
  await expect(editor(page)).toHaveCount(0);
  await expect(notice).toHaveCount(0);
});

test("a draft outlives its layer, and its keys reach no other one", async ({
  studio,
  page,
}) => {
  await type(studio, 3, "Kept");
  const without = board(alpha + line("Gamma"));
  await studio.writeOutside(without);
  await expect(page.locator(".text-lost")).toContainText("layer is gone");
  await expect(editor(page)).toHaveValue("Kept");
  for (let i = 0; i < 8; i++) await page.keyboard.press("Backspace");
  await expect(studio.layers()).toHaveCount(6);
  expect(studio.read()).toBe(without);
  await studio.button("Discard mine").click();
  await expect(editor(page)).toHaveCount(0);

  // Nothing was typed here, so the editor goes away with its layer.
  await studio.click(studio.node(3), { modifiers: ["ControlOrMeta"] });
  await page.keyboard.press("Enter");
  await expect(editor(page)).toBeFocused();
  const less = board(alpha);
  await studio.writeOutside(less);
  await expect(editor(page)).toHaveCount(0);
  await studio.page.evaluate(() =>
    (document.activeElement as HTMLElement)?.blur(),
  );
  for (let i = 0; i < 4; i++) await page.keyboard.press("Backspace");
  await page.waitForTimeout(500);
  expect(studio.read()).toBe(less);
});

/** However slow or fast the machine is, no time passes for Studio until somebody presses a key. */
const stopTimeUntil = (page: Page, last: string) =>
  page.evaluate((last) => {
    const { now } = Date;
    const stopped = now();
    Date.now = () => stopped;
    addEventListener("keyup", ({ key }) => {
      if (key === last) Date.now = now;
    });
  }, last);

test("Escape saves the text like in Figma, and undo takes it back", async ({
  studio,
  page,
}) => {
  await type(studio, 3, "Done");
  await stopTimeUntil(page, "Backspace");
  await page.keyboard.press("Escape");
  await expect(editor(page)).toHaveCount(0);
  // A Backspace that comes a moment too late.
  await page.keyboard.press("Backspace");
  await studio.saved(board(alpha + line("Done") + line("Gamma")));
  await expect(selected(page)).toContainText("Done");
  await page.keyboard.press("Control+z");
  await studio.saved(board());
});

test("Delete right after an edit is about the layer that was chosen since", async ({
  studio,
  page,
}) => {
  await type(studio, 3, "Done");
  await stopTimeUntil(page, "Delete");
  await page.keyboard.press("Enter");
  await expect(editor(page)).toHaveCount(0);
  await studio.saved(board(alpha + line("Done") + line("Gamma")));
  // Without any other key.
  await studio.layers().filter({ hasText: "Gamma" }).last().click();
  await expect(selected(page)).toContainText("Gamma");
  await page.locator(".viewport").focus();
  await page.keyboard.press("Delete");
  await studio.saved(board(alpha + line("Done")));
});

test.describe("a narrow text", () => {
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";
export default () => <Stack width={400} padding={20} align="start"><Text>Hi</Text></Stack>;
`,
  });
  test("has an editor that grows with what is typed", async ({
    studio,
    page,
  }) => {
    await type(studio, 1, "A longer line of text");
    const clipped = () =>
      editor(page).evaluate((node) => [
        node.scrollWidth - node.clientWidth,
        node.scrollHeight - node.clientHeight,
      ]);
    expect(Math.max(...(await clipped()))).toBeLessThanOrEqual(1);
    const one = (await editor(page).boundingBox())!;
    expect(one.width).toBeLessThan(200);
    await page.keyboard.type(", which needs more than a single line of it now");
    expect(Math.max(...(await clipped()))).toBeLessThanOrEqual(1);
    const two = (await editor(page).boundingBox())!;
    expect(two.height).toBeGreaterThan(one.height * 1.5);
    // It wraps where the text itself will.
    expect(two.width).toBeLessThanOrEqual(361);
  });
});
