import { board, line } from "./board";
import { expect, test } from "./studio";

const box = (width: number) =>
  `import { Box, Stack } from "@lesomnus/nox";
export default () => <Stack align="start" padding={20}><Box width={${width}} height={40} background="surface" /></Stack>;
`;
test.describe("drags in quick succession", () => {
  test.use({ source: box(320) });
  test("start from the last value, also when sizes come back", async ({
    studio,
    page,
  }) => {
    test.setTimeout(60_000);
    // The answers of the edit server fall between the drags.
    let turn = 0;
    await page.route("**/__nox/server/v1/rpc", async (route) => {
      await new Promise((done) => setTimeout(done, (turn++ * 17) % 60));
      await route.continue();
    });
    await page.keyboard.press("Control+0");
    await studio.selectLayer(1);
    for (const [by, end] of [
      [10, 370],
      [-10, 320],
      [10, 370],
    ]) {
      for (let i = 0; i < 5; i++) {
        const handle = await studio.center(studio.button("Resize right"));
        await page.mouse.move(handle.x, handle.y);
        await page.mouse.down();
        await page.mouse.move(handle.x + by, handle.y, { steps: 2 });
        await page.mouse.up();
        await page.waitForTimeout(i * 40);
      }
      await studio.saved(box(end));
    }
  });
});

test.describe("undo", () => {
  test.use({ source: board() });
  test("waits for an edit that is being saved, and stops quietly", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(3);
    // Nothing has been saved yet when the second key arrives.
    await page.keyboard.press("Delete");
    await page.keyboard.press("Control+z");
    await expect(studio.layers()).toHaveCount(7);
    await studio.saved(board());

    await page.keyboard.press("Control+Shift+z");
    await studio.saved(board(line("Alpha", ' size="sm"') + line("Gamma")));
    for (let i = 0; i < 5; i++) await page.keyboard.press("Control+z");
    await studio.saved(board());
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(studio.button("Undo")).toBeDisabled();
  });

  test("reaches a value that was scrubbed and is being saved", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(1);
    await page.route("**/__nox/server/v1/rpc", async (route) => {
      await new Promise((done) => setTimeout(done, 300));
      await route.continue();
    });
    await studio.dragBy(page.getByText("Gap", { exact: true }), 9, 0);
    await page.mouse.up();
    // The click at the end moved the focus to the field.
    await expect(studio.field("gap")).toBeFocused();
    await page.keyboard.press("Control+z");
    await expect(studio.button("Redo")).toBeEnabled({ timeout: 15_000 });
    await studio.saved(board());
  });
});
