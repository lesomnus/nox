import { expect, test } from "@playwright/test";

const story = "/iframe.html?id=components-taginput--default&viewMode=story";

test("tags support keyboard selection, deletion and copying as whole items", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(story);
  const input = page.getByRole("textbox", { name: "Tags", exact: true });
  const tags = input.locator("[data-tag]");
  await input.press("End");
  await input.pressSequentially("Testing,");
  await expect(tags).toHaveText(["Design", "Frontend", "Testing"]);
  await input.press("ArrowLeft");
  await input.press("Backspace");
  await expect(tags).toHaveText(["Design", "Testing"]);
  await input.press("End");
  await input.press("Shift+ArrowLeft");
  await input.press("Shift+ArrowLeft");
  await expect(input.locator("[data-tag][data-selected]")).toHaveText([
    "Design",
    "Testing",
  ]);
  await input.press("Control+c");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("Design, Testing");
  await input.getByRole("button", { name: "Remove tag Testing" }).click();
  await expect(tags).toHaveText(["Design"]);
});

test("dragging from text across a chip keeps its selection and suppresses remove hover", async ({
  page,
}) => {
  await page.goto(story);
  const input = page.getByRole("textbox", { name: "Tags", exact: true });
  const chip = input.locator("[data-tag=Frontend]");
  const remove = chip.getByRole("button", { name: "Remove tag Frontend" });
  await input.press("End");
  await input.pressSequentially(" draft");
  const draftX = await input.evaluate((editor) => {
    const range = document.createRange();
    range.selectNodeContents(editor.lastChild!);
    return range.getBoundingClientRect().right - 1;
  });
  const [chipBox, removeBox] = await Promise.all([
    chip.boundingBox(),
    remove.boundingBox(),
  ]);
  const y = chipBox!.y + chipBox!.height / 2;
  await page.mouse.move(draftX, y);
  await page.mouse.down();
  await page.mouse.move(chipBox!.x + 6, y, { steps: 8 });
  await expect(chip).toHaveAttribute("data-selected", "");
  for (let attempt = 0; attempt < 6; attempt++) {
    await page.mouse.move(removeBox!.x + removeBox!.width / 2, y);
    await expect(chip).toHaveAttribute("data-selected", "");
    await expect(remove).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await page.mouse.move(chipBox!.x + 6, y);
    await expect(chip).toHaveAttribute("data-selected", "");
  }
  await page.mouse.up();
  await page.mouse.move(removeBox!.x + removeBox!.width / 2, y);
  await expect(remove).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
});
