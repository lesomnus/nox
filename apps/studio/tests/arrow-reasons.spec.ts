import type { Page } from "@playwright/test";
import { board } from "./board";
import { expect, test } from "./studio";

test.use({ source: board() });
const status = (page: Page) => page.locator("p[role=status]");

test("an arrow key that moves nothing says why", async ({ studio, page }) => {
  // In Layers the arrow keys go from row to row.
  const choose = async (index: number) => {
    await studio.selectLayer(index);
    await page.locator(".viewport").focus();
  };
  await choose(2);
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText(
    "Stack puts what is in it one below another. Press ↑ or ↓ to change the order.",
  );
  await page.keyboard.press("ArrowUp");
  await expect(status(page)).toHaveText("Text is already the first in Stack.");
  await choose(4);
  await page.keyboard.press("ArrowDown");
  await expect(status(page)).toHaveText("Text is already the last in Stack.");
  await choose(6);
  await page.keyboard.press("ArrowDown");
  await expect(status(page)).toHaveText(
    "Text is alone in Box, so there is nothing to change places with.",
  );
  // No direction helps it.
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText(
    "Text is alone in Box, so there is nothing to change places with.",
  );
  await choose(0);
  await page.keyboard.press("ArrowDown");
  await expect(status(page)).toHaveText(
    "Stack is the outermost layer, so there is nowhere to move it.",
  );
  expect(studio.read()).toBe(board());
});

test.describe("the only child of a Section", () => {
  test.use({
    source: `import { Section, Stack, Text } from "@lesomnus/nox";
export default function Page() {
  return (
    <Stack>
      <Section title="Numbers">
        <Text>Only</Text>
      </Section>
    </Stack>
  );
}
`,
  });
  test("is alone in every direction", async ({ studio, page }) => {
    await studio.layers().filter({ hasText: "Only" }).first().click();
    await page.locator(".viewport").focus();
    for (const key of ["ArrowDown", "ArrowUp", "ArrowRight"]) {
      await page.keyboard.press(key);
      await expect(status(page)).toHaveText(
        "Text is alone in Section, so there is nothing to change places with.",
      );
    }
  });
});
