import { expect, test } from "@playwright/test";

const story = (name: string) =>
  `/iframe.html?id=components-filterbar--${name}&viewMode=story`;

test("filters are in a row where there is room", async ({ page }) => {
  await page.goto(story("default"));
  await expect(page.getByLabel("State")).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0);
  const tops = await page
    .locator("input, select")
    .evaluateAll((all) =>
      all.map((node) => Math.round(node.getBoundingClientRect().bottom)),
    );
  expect(new Set(tops).size).toBe(1);
});

test("on a phone they are behind a button that counts them", async ({
  page,
}) => {
  await page.goto(story("narrow"));
  const button = page.getByRole("button", { name: "Filters 1" });
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Search")).toBeVisible();
  await expect(page.getByLabel("State")).toBeHidden();
  const boxes = await Promise.all(
    [button, page.getByLabel("Search")].map((at) => at.boundingBox()),
  );
  expect(boxes[0]!.y + boxes[0]!.height).toBeCloseTo(
    boxes[1]!.y + boxes[1]!.height,
    0,
  );
  await button.press("Enter");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await page.getByLabel("Place").selectOption("hq");
  await expect(page.getByRole("button", { name: "Filters 2" })).toBeVisible();
  await button.or(page.getByRole("button", { name: "Filters 2" })).click();
  await expect(page.getByLabel("Place")).toBeHidden();
});
