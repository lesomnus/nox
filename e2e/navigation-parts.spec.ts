import { expect, test, type Page } from "@playwright/test";

const open = (page: Page, story: string, width = 480) =>
  page.goto(
    `/iframe.html?id=components-${story}&viewMode=story&args=width:${width}`,
  );
const overflow = (page: Page) =>
  page.locator("[data-frame]").evaluate((frame) => {
    const { left, right } = frame.getBoundingClientRect();
    return [...frame.querySelectorAll("nav *, ul *, [role=meter] *")]
      .filter((node) => {
        const box = node.getBoundingClientRect();
        return box.width > 1 && (box.right > right + 1 || box.left < left - 1);
      })
      .map((node) => node.outerHTML.slice(0, 80));
  });

test("the pages go forward and back, and the focus stays at the end", async ({
  page,
}) => {
  await open(page, "pagination--default");
  const next = page.getByRole("button", { name: "Next" });
  await expect(page.getByRole("button", { name: "Previous" })).toBeDisabled();
  await expect(page.getByRole("status")).toContainText("Page 1 of 3");
  await next.click();
  await next.click();
  await expect(page.getByText("3 / 3", { exact: true })).toBeVisible();
  await expect(next).toBeDisabled();
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("3 / 3", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Previous" }).click();
  await expect(page.getByText("2 / 3", { exact: true })).toBeVisible();
});

test("numbers keep the arrows in place", async ({ page }) => {
  await open(page, "pagination--numbers", 328);
  const many = page.getByRole("navigation", { name: "Many" });
  await expect(many.locator('[aria-current="page"]')).toHaveText("12");
  const next = many.getByRole("button", { name: "Next" });
  const before = (await next.boundingBox())!;
  await many.getByRole("button", { name: "Page 1", exact: true }).click();
  await expect(many.locator('[aria-current="page"]')).toHaveText("1");
  expect((await next.boundingBox())!.x).toBeCloseTo(before.x, 0);
  expect((await next.boundingBox())!.y).toBe(before.y);
  expect(await overflow(page)).toEqual([]);
});

test("a whole tile is one link", async ({ page }) => {
  await open(page, "stat--links", 720);
  const tile = page.getByRole("listitem").filter({ hasText: "Overdue" });
  const link = tile.getByRole("link", { name: "Overdue", exact: true });
  await expect(link).toHaveAccessibleDescription("3");
  const box = (await tile.boundingBox())!;
  await page.mouse.click(box.x + box.width - 4, box.y + box.height - 4);
  await expect(page).toHaveURL(/#overdue$/);
});

for (const width of [300, 900])
  test(`long names and bars end inside of ${width}px`, async ({ page }) => {
    for (const story of ["breadcrumbs--in-page-header", "meter--bars"]) {
      await open(page, story, width);
      await expect(page.locator("[data-frame]")).toBeVisible();
      expect(await overflow(page)).toEqual([]);
    }
    const bars = await page
      .getByRole("list", { name: "Assets by type" })
      .getByRole("listitem")
      .evaluateAll((rows) =>
        rows.map((row) => row.children[1].getBoundingClientRect().left),
      );
    expect(new Set(bars.map(Math.round)).size).toBe(1);
  });

test("a list can try again", async ({ page }) => {
  await open(page, "list--states");
  await expect(page.getByRole("alert")).toContainText("Tried 1 times.");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("alert")).toContainText("Tried 2 times.");
});

test("the accent colors only the main action", async ({ page }) => {
  await page.goto("/iframe.html?id=components-button--accent&viewMode=story");
  const look = (name: string, nth = 0) =>
    page
      .getByRole("button", { name })
      .nth(nth)
      .evaluate((node) => {
        const { backgroundColor, color } = getComputedStyle(node);
        return [backgroundColor, color];
      });
  await expect(page.getByRole("button").first()).toBeVisible();
  const accent = ["rgb(37, 99, 235)", "rgb(255, 255, 255)"];
  expect(await look("Save changes")).toEqual(accent);
  expect((await look("Delete project"))[0]).not.toBe(accent[0]);
  expect((await look("Cancel"))[0]).toBe("rgba(0, 0, 0, 0)");
  await page.goto("/iframe.html?id=components-button--solid&viewMode=story");
  await expect(page.getByRole("button")).toBeVisible();
  expect((await look("Save changes"))[0]).not.toBe(accent[0]);
});

test("a tile that filters stays pressed", async ({ page }) => {
  await open(page, "stat--pressed");
  const found = page.getByRole("button", { name: "found" });
  await expect(found).toHaveAttribute("aria-pressed", "false");
  await found.click();
  await expect(found).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(1);
});

test("a large button is as high as the input beside it", async ({ page }) => {
  await page.goto("/iframe.html?id=components-button--large&viewMode=story");
  const height = async (locator: ReturnType<Page["getByRole"]>) =>
    (await locator.boundingBox())!.height;
  await expect(page.getByRole("textbox")).toBeVisible();
  const field = await page
    .getByRole("textbox")
    .evaluate(
      (node) =>
        node.closest("[data-nox-form-control]")!.getBoundingClientRect().height,
    );
  expect(field).toBeGreaterThan(43);
  for (const name of ["Find", "Scan", "Extend"])
    expect(await height(page.getByRole("button", { name }))).toBeCloseTo(
      field,
      0,
    );
  expect(await height(page.getByRole("link", { name: "Return" }))).toBeCloseTo(
    field,
    0,
  );
});

test("a dialog is as wide as it says, and as the window", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 640 });
  await page.goto("/iframe.html?id=components-dialog--wide&viewMode=story");
  await page.getByRole("button", { name: "Open dialog" }).click();
  const dialog = page.getByRole("dialog");
  const width = () =>
    dialog.evaluate((node) => (node as HTMLElement).offsetWidth);
  expect(await width()).toBe(720);
  await page.setViewportSize({ width: 360, height: 640 });
  expect(await width()).toBeLessThan(344);
});
