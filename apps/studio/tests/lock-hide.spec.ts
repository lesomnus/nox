import type { Page } from "@playwright/test";
import { board, line } from "./board";
import { expect, test } from "./studio";

const source = board();
test.use({ source });

const status = (page: Page) => page.locator("p[role=status]");
const selected = (page: Page) =>
  page.locator('[role="treeitem"][aria-selected="true"]');

test("a click goes through a locked layer, and Layers still selects it", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  await page.keyboard.press("Control+Shift+l");
  await expect(status(page)).toContainText("Locked Text.");
  await expect(
    studio.layers().nth(3).getByRole("button", { name: "Unlock Text" }),
  ).toBeVisible();
  // It has no handles, and the arrows leave it where it is.
  await expect(page.locator(".selection")).toBeVisible();
  await expect(page.locator(".handle")).toHaveCount(0);
  await page.locator(".viewport").focus();
  await page.keyboard.press("ArrowUp");
  await expect(status(page)).toHaveText(
    "Text is locked. Unlock it to move it on the canvas.",
  );

  await studio.click(studio.node(3), { modifiers: ["Control"] });
  await expect(studio.layers().nth(1)).toHaveAttribute("aria-selected", "true");
  await studio.click(studio.node(2), { modifiers: ["Control"] });
  await expect(studio.layers().nth(2)).toHaveAttribute("aria-selected", "true");
  // Neither do all siblings include it, nor does Tab stop there.
  await page.keyboard.press("Control+a");
  await expect(selected(page)).toHaveCount(2);
  await studio.click(studio.node(2), { modifiers: ["Control"] });
  await page.keyboard.press("Tab");
  await expect(studio.layers().nth(4)).toHaveAttribute("aria-selected", "true");

  await studio.selectLayer(3);
  await page.keyboard.press("Control+Shift+l");
  await expect(status(page)).toHaveText("Unlocked Text.");
  await studio.click(studio.node(3), { modifiers: ["Control"] });
  await expect(studio.layers().nth(3)).toHaveAttribute("aria-selected", "true");
  expect(studio.read()).toBe(source);
});

test("a locked container takes all that is in it along", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  await page.keyboard.press("Control+Shift+l");
  await studio.click(studio.node(3), { modifiers: ["Control"] });
  await expect(studio.layers().nth(0)).toHaveAttribute("aria-selected", "true");
  // A rectangle finds only the other one.
  const frame = (await page.locator(".art").boundingBox())!;
  await page.mouse.move(frame.x - 30, frame.y + 5);
  await page.mouse.down();
  await page.mouse.move(frame.x + 90, frame.y + frame.height - 25, {
    steps: 5,
  });
  await page.mouse.up();
  await expect(selected(page)).toHaveCount(1);
  await expect(studio.layers().nth(5)).toHaveAttribute("aria-selected", "true");
});

test("hidden layers leave the canvas and stay in the file", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(2);
  await studio
    .layers()
    .nth(4)
    .click({ modifiers: ["Control"] });
  await page.keyboard.press("Control+Shift+h");
  await expect(status(page)).toContainText("Hid 2 layers while designing.");
  await expect(studio.node(2)).toBeHidden();
  await expect(studio.node(4)).toBeHidden();
  await expect(studio.node(3)).toBeVisible();
  // History has its key without the others.
  await expect(page.getByRole("region", { name: "History" })).toHaveCount(0);
  await page.screenshot({ path: "/tmp/ad37-hide.png" });
  expect(studio.read()).toBe(source);

  // Preview shows the screen as it is.
  await page.keyboard.press("Control+e");
  await expect(studio.node(2)).toBeVisible();
  await page.keyboard.press("Control+e");
  await expect(studio.node(2)).toBeHidden();

  // An edit gives other layers new IDs, and these stay the same ones.
  await studio.selectLayer(3);
  await page.keyboard.press("Control+d");
  await studio.saved(source.replace(line("Beta"), line("Beta") + line("Beta")));
  await expect(studio.screen().getByText("Gamma")).toBeHidden();
  await expect(studio.screen().getByText("Beta")).toHaveCount(2);
  await expect(studio.screen().getByText("Beta").last()).toBeVisible();
  await page.keyboard.press("Control+z");
  await studio.saved(source);
  await expect(studio.node(4)).toBeHidden();

  // The browser remembers it.
  await page.reload();
  await expect(studio.layers().first()).toBeVisible({ timeout: 20_000 });
  await studio.loaded();
  await expect(studio.node(4)).toBeHidden();
  await studio
    .layers()
    .nth(4)
    .getByRole("button", { name: "Stop hiding Text" })
    .click();
  await expect(studio.node(4)).toBeVisible();
  await expect(studio.node(2)).toBeHidden();
});

test("a deleted layer is still locked and hidden after an undo", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  await page.keyboard.press("Control+Shift+l");
  await studio.selectLayer(4);
  await page.keyboard.press("Control+Shift+h");
  await expect(studio.node(4)).toBeHidden();
  // Both go with their container.
  await studio.selectLayer(1);
  await page.keyboard.press("Delete");
  await expect.poll(() => studio.read()).not.toContain("Beta");
  await page.keyboard.press("Control+z");
  await studio.saved(source);
  await expect(
    studio.layers().nth(3).getByRole("button", { name: "Unlock Text" }),
  ).toBeVisible();
  await expect(studio.node(4)).toBeHidden();
  await expect(studio.node(2)).toBeVisible();
  await expect(page.getByRole("button", { name: "Unlock Text" })).toHaveCount(
    1,
  );
});

test("the menu says what it would do", async ({ studio, page }) => {
  await studio.selectLayer(6);
  await studio.click(studio.node(6), { button: "right" });
  await page.getByRole("menuitem", { name: "Hide while designing" }).click();
  await expect(studio.node(6)).toBeHidden();
  await studio.layers().nth(6).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Stop hiding" }).click();
  await expect(studio.node(6)).toBeVisible();
  await studio.click(studio.node(6), { button: "right" });
  await page.getByRole("menuitem", { name: "Lock on the canvas" }).click();
  await studio.click(studio.node(6), { modifiers: ["Control"] });
  await expect(studio.layers().nth(5)).toHaveAttribute("aria-selected", "true");
  await studio.layers().nth(6).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Unlock" }).click();
  await studio.click(studio.node(6), { modifiers: ["Control"] });
  await expect(studio.layers().nth(6)).toHaveAttribute("aria-selected", "true");
});

test("a field keeps these keys", async ({ studio, page }) => {
  await studio.selectLayer(1);
  await studio.field("gap").click();
  await page.keyboard.press("Control+Shift+l");
  await page.keyboard.press("Control+Shift+h");
  await expect(studio.node(1)).toBeVisible();
  await expect(page.getByRole("button", { name: "Unlock Stack" })).toHaveCount(
    0,
  );
});

test.describe("a dialog", () => {
  test.use({
    source: board(
      undefined,
      `        <Dialog open={false}>
          <Text>Inside</Text>
        </Dialog>
`,
      "Box, Dialog, Stack, Text",
    ),
  });
  test("opens and closes, as its eye does", async ({ studio, page }) => {
    const before = studio.read();
    await studio.selectLayer(6);
    await page.keyboard.press("Control+Shift+h");
    await expect(studio.screen().getByText("Inside")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Show Dialog while designing" }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Control+Shift+h");
    await expect(studio.screen().getByText("Inside")).toBeHidden();
    expect(studio.read()).toBe(before);
  });
});
