import { expect, test, type Page } from "@playwright/test";

const open = (page: Page, story: string, width: number) =>
  page.goto(
    `/iframe.html?id=components-actions--${story}&viewMode=story&args=width:${width}`,
  );
const resize = (page: Page, width: number) =>
  page.locator("[data-frame]").evaluate((node, value) => {
    (node as HTMLElement).style.width = `${value}px`;
  }, width);

test("what has no room is in the menu, and comes back", async ({ page }) => {
  await open(page, "default", 1000);
  const group = page.getByRole("group", { name: "Asset" });
  const more = group.getByRole("button", { name: "More actions" });
  await expect(group.getByRole("button", { name: "Delete" })).toBeVisible();
  await expect(more).toHaveCount(0);
  for (const width of [520, 440, 300, 240]) {
    await resize(page, width);
    await expect(more).toBeVisible();
    await expect(group.getByRole("button", { name: "Move" })).toBeVisible();
    // One line, as high as one button, and all of it inside.
    const line = await group.evaluate((node) => {
      const own = node.getBoundingClientRect();
      const boxes = [...node.children].map((n) => n.getBoundingClientRect());
      return {
        outside: Math.max(...boxes.map((box) => box.right)) - own.right,
        heights: new Set(boxes.map((box) => Math.round(box.height))).size,
        tops: new Set(boxes.map((box) => Math.round(box.top))).size,
      };
    });
    expect(line.outside, `${width}px`).toBeLessThan(1);
    expect(line).toMatchObject({ heights: 1, tops: 1 });
  }
  await more.click();
  const remove = page.getByRole("menuitem", { name: "Delete" });
  const look = () =>
    remove.evaluate((node) => {
      const probe = document.createElement("i");
      probe.style.color = "var(--ui-action-error-color)";
      node.append(probe);
      const danger = getComputedStyle(probe).color;
      probe.remove();
      return getComputedStyle(node).color === danger;
    });
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => {
      document.documentElement.dataset.uiTheme = theme;
      document.documentElement.dataset.theme = theme;
    }, theme);
    await page.mouse.move(0, 0);
    expect(await look(), theme).toBe(true);
    if (theme === "light")
      await expect(remove).toHaveCSS("color", "rgb(156, 55, 55)");
    await remove.hover();
    expect(await look(), `${theme}, hovered`).toBe(true);
  }
  await remove.click();
  await expect(page.getByLabel("Last action")).toHaveText("Delete");
  // A link in the menu goes where the link would go.
  await more.click();
  await page.getByRole("menuitem", { name: "Print a label" }).click();
  await expect(page).toHaveURL(/#label$/);
  await expect(page.getByLabel("Last action")).toHaveText("Print a label");
  await resize(page, 1000);
  await expect(more).toHaveCount(0);
  await expect(
    group.getByRole("link", { name: "Print a label" }),
  ).toBeVisible();
});

test("a font that comes later is measured again", async ({ page }) => {
  await open(page, "default", 520);
  const group = page.getByRole("group", { name: "Asset" });
  await expect(
    group.getByRole("button", { name: "More actions" }),
  ).toBeVisible();
  await group.evaluate((node) => (node.style.letterSpacing = "0.15em"));
  await expect
    .poll(() =>
      group.evaluate(
        (node) =>
          node.lastElementChild!.getBoundingClientRect().right -
          node.getBoundingClientRect().right,
      ),
    )
    .toBeLessThan(1);
  await expect(group.getByRole("button", { name: "Move" })).toBeVisible();
});

test("the main action stays wherever it is", async ({ page }) => {
  await open(page, "in-places", 260);
  const header = page.locator("[data-frame] header").first();
  await expect(header.getByRole("button", { name: "Move" })).toBeVisible();
  await expect(
    header.getByRole("button", { name: "More actions" }),
  ).toBeVisible();
  expect(
    await page
      .locator("[data-frame]")
      .evaluate((node) => node.scrollWidth - node.clientWidth),
  ).toBeLessThanOrEqual(0);
});
