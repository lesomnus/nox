import { expect, test, type Page } from "@playwright/test";

const open = (page: Page, story: string) =>
  page.goto(`/iframe.html?id=components-toast--${story}&viewMode=story`);
const toasts = (page: Page) => page.locator("[data-toast]");
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test("messages stack, say what they mean, and close", async ({ page }) => {
  await open(page, "default");
  await button(page, "Copy link").click();
  await button(page, "Pay").click();
  await expect(toasts(page)).toHaveCount(2);
  const region = page.getByRole("region", { name: "Notifications" });
  await expect(region.getByRole("status")).toHaveText("The link is copied.");
  await expect(region.getByRole("alert")).toContainText("rejected by the bank");
  await expect(page.locator('[data-toast="danger"]')).toHaveCount(1);
  const [first, second] = await toasts(page).evaluateAll((all) =>
    all.map((node) => node.getBoundingClientRect().bottom),
  );
  expect(second).toBeGreaterThan(first);
  await toasts(page).first().getByRole("button", { name: "Dismiss" }).click();
  await expect(toasts(page)).toHaveCount(1);
  // A fifth one takes the place of the oldest, and what went wrong stays.
  for (let i = 0; i < 5; i++) await button(page, "Save").click();
  await expect(toasts(page)).toHaveCount(4);
  await expect(page.locator('[data-toast="danger"]')).toHaveCount(1);
  await button(page, "Close all").click();
  await expect(toasts(page)).toHaveCount(0);
});

test("a message goes by itself, but not under the pointer or with the focus", async ({
  page,
}) => {
  await open(page, "default");
  await button(page, "Short").click();
  await toasts(page).hover();
  await page.waitForTimeout(1500);
  await expect(toasts(page)).toHaveCount(1);
  await page.mouse.move(0, 0);
  await expect(toasts(page)).toHaveCount(0);

  await button(page, "Short").click();
  await expect(toasts(page)).toHaveCount(1);
  await toasts(page).getByRole("button").focus();
  await page.waitForTimeout(1500);
  await expect(toasts(page)).toHaveCount(1);
  // Whoever closes it goes on where they were.
  await page.keyboard.press("Escape");
  await expect(toasts(page)).toHaveCount(0);
  await expect(button(page, "Short")).toBeFocused();
});

test("an action closes the message, and an id replaces it", async ({
  page,
}) => {
  await open(page, "default");
  await button(page, "Archive").click();
  await button(page, "Undo").click();
  await expect(page.getByText("Undone: 1")).toBeVisible();
  await expect(toasts(page)).toHaveCount(0);
  await button(page, "Upload").click();
  await expect(toasts(page)).toHaveText("Uploading…");
  await expect(toasts(page)).toHaveText("The file is uploaded.");
  await expect(toasts(page)).toHaveAttribute("data-toast", "success");
});

test("a message can be pressed while a modal dialog is open", async ({
  page,
}) => {
  await open(page, "with-dialog");
  await button(page, "New project").click();
  await button(page, "Create taken").click();
  const dialog = page.getByRole("dialog");
  // In the accessibility tree of the dialog, and not under its backdrop.
  await expect(dialog.getByRole("alert")).toHaveText("The name is taken.");
  await dialog.getByRole("button", { name: "Dismiss" }).click();
  await expect(toasts(page)).toHaveCount(0);
  await expect(dialog).toBeVisible();

  await button(page, "Create taken").click();
  await toasts(page).getByRole("button").focus();
  await page.keyboard.press("Escape");
  await expect(toasts(page)).toHaveCount(0);
  await expect(dialog).toBeVisible();

  // It outlives the dialog that it was in.
  await button(page, "Create taken").click();
  await expect(toasts(page)).toHaveCount(1);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(toasts(page)).toHaveCount(2);
  await toasts(page).last().getByRole("button", { name: "Dismiss" }).click();
  await expect(toasts(page)).toHaveCount(1);
  // A message that was there before the dialog comes into it.
  await button(page, "New project").click();
  await dialog.getByRole("button", { name: "Dismiss" }).click();
  await expect(toasts(page)).toHaveCount(0);
});

test("reduced motion moves nothing", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "default");
  await button(page, "Copy link").click();
  await expect(toasts(page)).toHaveCount(1);
  expect(
    await toasts(page).evaluate((node) => node.getAnimations().length),
  ).toBe(0);
});

for (const dir of ["ltr", "rtl"])
  test(`stays inside of a phone, ${dir}`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await open(page, "tones");
    await page.evaluate((dir) => (document.documentElement.dir = dir), dir);
    await expect(toasts(page)).toHaveCount(4);
    for (const toast of await toasts(page).all()) {
      const box = (await toast.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(15);
      expect(box.x + box.width).toBeLessThanOrEqual(345);
    }
  });

test("a narrow window has the messages at the top, clear of what is below", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, "default");
  await button(page, "Pay").click();
  const box = (await toasts(page).boundingBox())!;
  expect(box.y).toBeLessThan(24);
  expect(box.x).toBeCloseTo(360 - box.x - box.width, 0);
  await page.setViewportSize({ width: 900, height: 640 });
  await expect
    .poll(async () => (await toasts(page).boundingBox())!.y)
    .toBeGreaterThan(400);
});
