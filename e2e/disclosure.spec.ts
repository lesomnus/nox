import { expect, test } from "@playwright/test";

test("a disclosure shows more in place", async ({ page }) => {
  await page.goto(
    "/iframe.html?id=components-disclosure--default&viewMode=story",
  );
  const button = page.getByRole("button", { name: "Details", exact: true });
  const more = page.getByText("Items that were thrown away");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(button).toHaveAccessibleDescription(/counted by its state/);
  await expect(more).toBeHidden();
  await button.press("Enter");
  await expect(more).toBeVisible();
  const less = page.getByRole("button", { name: "Less" });
  await expect(less).toBeFocused();
  await expect(less).toHaveAttribute("aria-expanded", "true");
  await less.click();
  await expect(more).toBeHidden();
  // The other one starts open.
  await expect(
    page.getByRole("button", { name: "Hide details" }),
  ).toBeVisible();
});

test("a tooltip is for a pointer that rests and for the keyboard", async ({
  page,
}) => {
  await page.goto("/iframe.html?id=components-tooltip--default&viewMode=story");
  const button = page.getByRole("button", { name: "Copy" });
  const hint = page.getByRole("tooltip");
  await expect(button).toBeVisible();
  await button.hover();
  await expect(hint).toHaveText("Copy the link");
  await expect(button).toHaveAccessibleDescription("Copy the link");
  await page.getByRole("button", { name: "Something else" }).hover();
  await expect(hint).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
  await expect(hint).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(hint).toHaveCount(0);
  await expect(button).toBeFocused();
  // A press does something, so the text is out of the way.
  await button.hover();
  await expect(hint).toBeVisible();
  await page.mouse.down();
  await expect(hint).toHaveCount(0);
  await page.mouse.up();
});

test("Korean breaks between words, and other languages as before", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=components-disclosure--default&viewMode=story",
  );
  await expect(page.locator("[data-frame]")).toBeVisible();
  const breaks = await page.evaluate(() => {
    const of = (html: string, set: (root: HTMLElement) => void) => {
      const root = document.documentElement;
      const [lang, own] = [root.lang, root.dataset.noxLanguage];
      set(root);
      const box = document.createElement("div");
      box.innerHTML = html;
      document.body.append(box);
      const found = getComputedStyle(box.firstElementChild!).wordBreak;
      box.remove();
      root.lang = lang;
      if (own === undefined) delete root.dataset.noxLanguage;
      else root.dataset.noxLanguage = own;
      return found;
    };
    return {
      english: of("<p>x</p>", (root) => (root.lang = "en")),
      document: of("<p>x</p>", (root) => (root.lang = "ko-KR")),
      provider: of("<p>x</p>", (root) => {
        root.lang = "en";
        root.dataset.noxLanguage = "ko";
      }),
      part: of('<p lang="ko">x</p>', (root) => (root.lang = "en")),
      otherPart: of('<p lang="ja">x</p>', (root) => (root.lang = "ko")),
    };
  });
  expect(breaks).toEqual({
    english: "normal",
    document: "keep-all",
    provider: "keep-all",
    part: "keep-all",
    otherPart: "normal",
  });
});
