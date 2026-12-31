import { expect, test, type Page } from "@playwright/test";

const open = (page: Page, story: string, width = 520) =>
  page.goto(
    `/iframe.html?id=components-list--${story}&viewMode=story&args=width:${width}`,
  );
const status = (page: Page) => page.getByRole("status");

test("a row is a link as a whole, and its button works on its own", async ({
  page,
}) => {
  await open(page, "links");
  const row = page.getByRole("listitem").first();
  const box = (await row.boundingBox())!;
  // Far away from the text of the link.
  await page.mouse.click(box.x + box.width * 0.6, box.y + 4);
  await expect(status(page)).toHaveText("open 0");
  await expect(page).toHaveURL(/#lin@example\.com$/);
  await row.getByRole("button", { name: "Edit Lin Wu" }).click();
  await expect(status(page)).toHaveText("edit 0");
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("link", { name: "Lin Wu" })).toBeFocused();
  await expect(page.getByRole("link", { name: "Ana Ruiz" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("a disabled row does nothing", async ({ page }) => {
  await open(page, "buttons");
  await page.getByRole("button", { name: "JSON" }).click();
  await expect(status(page)).toHaveText("json");
  await page.getByRole("listitem").nth(1).click();
  await expect(status(page)).toHaveText("json");
  await expect(page.getByRole("button", { name: "PDF" })).toBeDisabled();
});

for (const width of [272, 900])
  test(`long text ends inside of a row of ${width}px`, async ({ page }) => {
    await open(page, "plain", width);
    const rows = page.getByRole("listitem");
    await expect(rows).toHaveCount(3);
    const boxes = await rows.nth(1).evaluate((row) => {
      const box = (node: Element) => node.getBoundingClientRect();
      const find = (text: string) =>
        [...row.querySelectorAll("*")].find(
          (node) => !node.children.length && node.textContent!.startsWith(text),
        )!;
      const title = find("Maximiliana");
      return {
        row: box(row),
        title: box(title),
        cut: title.scrollWidth > title.clientWidth,
        state: box(find("Away")),
        scroll: row.scrollWidth - row.clientWidth,
      };
    });
    expect(boxes.scroll).toBeLessThanOrEqual(0);
    expect(boxes.title.right).toBeLessThanOrEqual(boxes.row.right + 0.5);
    expect(boxes.state.right).toBeLessThanOrEqual(boxes.row.right + 0.5);
    // The state is below the name when there is no room beside it.
    expect(boxes.cut).toBe(width === 272);
    if (width === 272)
      expect(boxes.state.top).toBeGreaterThan(boxes.title.bottom);
    else expect(boxes.state.left).toBeGreaterThan(boxes.title.left + 300);
  });

test("the keyboard moves through a listbox and chooses", async ({ page }) => {
  await open(page, "single");
  const option = (name: RegExp) => page.getByRole("option", { name });
  await expect(option(/Free/)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(option(/Free/)).toBeFocused();
  // Moving alone does not choose.
  await expect(option(/Free/)).toHaveAttribute("aria-selected", "false");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  // The disabled one is left out.
  await expect(option(/Large/)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(option(/Large/)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(option(/Free/)).toBeFocused();
  await page.keyboard.press("t");
  await expect(option(/Team/)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(option(/Team/)).toHaveAttribute("aria-selected", "true");
  await expect(option(/Large/)).toHaveAttribute("aria-selected", "false");
  await page.keyboard.press("End");
  await expect(option(/Large/)).toBeFocused();
  await option(/Classic/).click({ force: true });
  await expect(option(/Team/)).toHaveAttribute("aria-selected", "true");
});

test("a listbox for several keeps the others", async ({ page }) => {
  await open(page, "multiple");
  const option = (name: string) => page.getByRole("option", { name });
  await expect(option("Team")).toBeVisible();
  // Tab goes to the one that is chosen.
  await page.keyboard.press("Tab");
  await expect(option("Team")).toBeFocused();
  await option("Free").click();
  await expect(option("Free")).toHaveAttribute("aria-selected", "true");
  await expect(option("Team")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Space");
  await expect(option("Free")).toHaveAttribute("aria-selected", "false");
});

test("a link and a button inside of a row that is a button", async ({
  page,
}) => {
  await open(page, "controls-inside");
  await page.getByRole("link", { name: "Lin Wu" }).click();
  await expect(status(page)).toHaveText("person");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(status(page)).toHaveText("cancel");
  // The text beside the link still belongs to the row.
  await page.mouse.click(
    ...(await page.getByRole("listitem").evaluate((row) => {
      const box = row.getBoundingClientRect();
      return [box.left + 12, box.bottom - 14] as [number, number];
    })),
  );
  await expect(status(page)).toHaveText("open");
});

test("the ends of a tall row are at its middle or beside the title", async ({
  page,
}) => {
  await page.goto("/iframe.html?id=components-list--aligned&viewMode=story");
  const offset = (align: string) =>
    page.locator(`[data-align-case=${align}]`).evaluate((row) => {
      const middle = (node: Element) => {
        const box = node.getBoundingClientRect();
        return box.top + box.height / 2;
      };
      const button = middle(row.querySelector("button")!);
      const title = document.createRange();
      title.selectNodeContents(
        row.querySelector("[data-press-surface] > div > div")!,
      );
      const line = title.getBoundingClientRect();
      return {
        row: Math.abs(button - middle(row)),
        title: Math.abs(button - line.top - line.height / 2),
      };
    });
  await expect(page.getByRole("button").first()).toBeVisible();
  expect((await offset("center")).row).toBeLessThan(1);
  expect((await offset("start")).title).toBeLessThan(2);
  // The button keeps away from the line above it.
  const room = await page
    .locator("[data-align-case=start]")
    .evaluate(
      (row) =>
        row.querySelector("button")!.getBoundingClientRect().top -
        row.getBoundingClientRect().top,
    );
  expect(room).toBeGreaterThanOrEqual(6);
});
