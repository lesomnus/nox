import type { Page } from "@playwright/test";
import { board, line } from "./board";
import { expect, test } from "./studio";

const source = board(
  undefined,
  line("Delta") + "        <Button>Go</Button>\n",
  "Box, Button, Stack, Text",
);
test.use({ source });
const status = (page: Page) => page.locator("p[role=status]");
const beta = (value: string) =>
  source.replace(
    "<Text>Beta",
    value ? `<Text style={{ opacity: ${value} }}>Beta` : "<Text>Beta",
  );

test("a digit is tens, and two quick ones are the number", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  await page.keyboard.press("5");
  await studio.saved(beta("0.5"));
  await expect(status(page)).toHaveText("Opacity 50 %.");
  await expect(studio.node(3)).toHaveCSS("opacity", "0.5");
  // Not a part of the last number any more.
  await page.waitForTimeout(900);
  await page.keyboard.press("2");
  await page.keyboard.press("5");
  await studio.saved(beta("0.25"));
  // The two were one step.
  await page.keyboard.press("Control+z");
  await studio.saved(beta("0.5"));
  await page.keyboard.press("Control+z");
  await studio.saved(source);
  await page.keyboard.press("Control+Shift+z");
  await studio.saved(beta("0.5"));
  // Fully opaque is what it is without a value.
  await page.keyboard.press("0");
  await studio.saved(source);
  await expect(status(page)).toHaveText("Opacity 100 %.");
});

test.describe("a style sheet that makes it transparent", () => {
  const faded = (style: string) => `export default function Page() {
  return (
    <main>
      <style>{".faded { opacity: 0.4 }"}</style>
      <p className="faded"${style}>
        One
      </p>
    </main>
  );
}
`;
  test.use({ source: faded(" style={{ opacity: 0.5 }}") });
  test("needs the value", async ({ studio, page }) => {
    await studio.layers().filter({ hasText: "One" }).first().click();
    await page.keyboard.press("0");
    await studio.saved(faded(" style={{ opacity: 1 }}"));
    await page.keyboard.press("Control+z");
    await studio.saved(faded(" style={{ opacity: 0.5 }}"));
  });
});

test("all that are selected get it, and the others say why not", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  await studio
    .layers()
    .nth(7)
    .click({ modifiers: ["Control"] });
  await page.keyboard.press("3");
  await studio.saved(beta("0.3"));
  await expect(status(page)).toHaveText("Opacity 30 %; Button has no opacity.");
  await studio.selectLayer(7);
  await page.keyboard.press("4");
  await expect(status(page)).toHaveText("Button has no opacity.");
  await studio.saved(beta("0.3"));
});

test("a field takes digits for itself", async ({ studio, page }) => {
  await studio.selectLayer(1);
  await studio.field("gap").fill("6");
  await studio.field("gap").press("Enter");
  const wide = source.replace("gap={8}", "gap={6}");
  await studio.saved(wide);
  // With a modifier they are something else, such as the zoom.
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+0");
  await page.keyboard.press("Shift+1");
  await page.keyboard.press("Alt+5");
  await expect(status(page)).not.toContainText("Opacity");
  expect(studio.read()).toBe(wide);
});
