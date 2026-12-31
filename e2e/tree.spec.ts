import { expect, test, type Page } from "@playwright/test";

const open = (page: Page, story: string, more = "") =>
  page.goto(`/iframe.html?id=components-tree--${story}&viewMode=story${more}`);
const item = (page: Page, name: RegExp) => page.getByRole("treeitem", { name });

test("the keyboard goes through the tree, opens and chooses", async ({
  page,
}) => {
  await open(page, "default");
  const items = page.getByRole("treeitem");
  await expect(items).toHaveCount(8);
  // Tab goes to the chosen one, and to one only.
  await page.keyboard.press("Tab");
  await expect(item(page, /^Storage/)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(item(page, /^Rack A/)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(item(page, /^Storage/)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(items).toHaveCount(7);
  await expect(item(page, /^Storage/)).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await page.keyboard.press("ArrowLeft");
  await expect(item(page, /^First floor/)).toBeFocused();
  await page.keyboard.press("End");
  await expect(item(page, /^Annex/)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Chosen: annex")).toBeVisible();
  await page.keyboard.press("Home");
  await expect(item(page, /^Headquarters/)).toBeFocused();
  // A busy machine can take longer between two letters than a person.
  await expect(async () => {
    await page.keyboard.press("Home");
    await page.keyboard.type("la");
    await expect(item(page, /^Laboratory/)).toBeFocused({ timeout: 100 });
  }).toPass();
  await page.keyboard.press("Tab");
  await expect(page.locator("[role=treeitem]:focus")).toHaveCount(0);
});

test("the arrow opens and closes without choosing", async ({ page }) => {
  await open(page, "default");
  await item(page, /^Rack A/).click();
  await expect(page.getByText("Chosen: rack")).toBeVisible();
  const floor = item(page, /^First floor/);
  await floor.locator("svg").first().click();
  await expect(page.getByRole("treeitem")).toHaveCount(5);
  await expect(page.getByText("Chosen: rack")).toBeVisible();
  // The one that had the focus is gone with what it was in.
  await expect(floor).toBeFocused();
});

test("the sides change with the direction of the text", async ({ page }) => {
  await open(page, "default");
  await page.evaluate(() => (document.documentElement.dir = "rtl"));
  await item(page, /^Storage/).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("treeitem")).toHaveCount(7);
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("treeitem")).toHaveCount(8);
});

test("rows can be links, whose arrow does not follow them", async ({
  page,
}) => {
  await open(page, "links");
  const cabinet = item(page, /^Cabinet/);
  await cabinet.locator("svg").click();
  await expect(item(page, /^Cable/)).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  await item(page, /^Cable/).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#e$/);
  // One that is disabled is passed over.
  await item(page, /^Projector/).focus();
  await page.keyboard.press("ArrowDown");
  await expect(cabinet).toBeFocused();
});

test("the app can keep what is open", async ({ page }) => {
  await open(page, "controlled", "&args=width:260");
  await item(page, /^Headquarters/).click();
  await expect(page.getByRole("treeitem")).toHaveCount(2);
  await page.getByRole("button", { name: "Open all" }).click();
  await expect(page.getByRole("treeitem")).toHaveCount(8);
  expect(
    await page
      .getByRole("tree")
      .evaluate((tree) => tree.scrollWidth - tree.clientWidth),
  ).toBe(0);
});
