import { expect, test } from "@playwright/test";

test("tabs stay in one line and the chosen one is in view", async ({
  page,
}) => {
  await page.goto("/iframe.html?id=components-tabs--narrow&viewMode=story");
  const list = page.getByRole("tablist");
  const inView = (name: string) =>
    list.evaluate((node, name) => {
      const box = node.getBoundingClientRect();
      const tab = [...node.children]
        .find((tab) => tab.textContent === name)!
        .getBoundingClientRect();
      return tab.left >= box.left && tab.right <= box.right;
    }, name);
  expect(
    await list.evaluate(
      (node) =>
        new Set(
          [...node.children].map((tab) => tab.getBoundingClientRect().top),
        ).size,
    ),
  ).toBe(1);
  await expect(list).toHaveAttribute("data-more", "start");
  expect(await inView("Workspace")).toBe(true);
  await list.getByRole("tab", { name: "Workspace" }).press("Home");
  await expect(list.getByRole("tab", { name: "Types" })).toBeFocused();
  await expect(list).toHaveAttribute("data-more", "end");
  expect(await inView("Types")).toBe(true);
  expect(await page.evaluate(() => scrollX + scrollY)).toBe(0);
});

test("tabs with room for all have no fade", async ({ page }) => {
  await page.goto("/iframe.html?id=components-tabs--default&viewMode=story");
  await expect(page.getByRole("tab")).toHaveCount(3);
  await expect(page.getByRole("tablist")).not.toHaveAttribute("data-more");
});
