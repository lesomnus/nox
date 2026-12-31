import { expect, test, type Locator } from "@playwright/test";

const open = (id: string) => `/iframe.html?id=${id}&viewMode=story`;
const outlined = (at: Locator) =>
  at.evaluateAll((all) =>
    all.map((node) => {
      const { boxShadow } = getComputedStyle(node);
      return (
        boxShadow.includes("inset") && !/^rgba\(0, 0, 0, 0\)/.test(boxShadow)
      );
    }),
  );

for (const colorScheme of ["light", "dark"] as const)
  test(`a field has an outline on every surface, ${colorScheme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    for (const id of [
      "components-form--default",
      "components-form--on-surfaces",
      "components-form--on-dialog",
      "components-settingsection--default",
    ]) {
      await page.goto(open(id));
      const fields = page.locator(
        "[data-nox-form-control] > :is(input:not([type=checkbox]), select, textarea)",
      );
      await expect(fields.first()).toBeVisible();
      expect(await outlined(fields), id).not.toContain(false);
    }
  });

test("the text of a setting section is smaller than its title", async ({
  page,
}) => {
  await page.goto(open("components-settingsection--default"));
  const size = await page
    .getByRole("group")
    .first()
    .locator(":scope > div > div")
    .first()
    .evaluate((node) => getComputedStyle(node).fontSize);
  expect(size).toBe("13px");
});

test("pages are below a table that is as high as its rows", async ({
  page,
}) => {
  await page.goto(open("layout-resource-pages--paged"));
  await expect(page.getByRole("navigation", { name: "Pages" })).toBeVisible();
  const at = await page.evaluate(() => {
    const box = (selector: string) =>
      document.querySelector(selector)!.getBoundingClientRect();
    return {
      section: box("[data-table-section]").bottom,
      table: box("#storybook-root table").bottom,
      nav: box("nav[aria-label='Pages']"),
      page: box("[data-list-page]").bottom,
    };
  });
  expect(at.section - at.table).toBeLessThan(2);
  expect(at.nav.top).toBeGreaterThan(at.section + 4);
  expect(at.page).toBeGreaterThan(at.nav.bottom + 4);
  // Also with a handle for scrolling sideways, which gets its own place.
  await page.setViewportSize({ width: 500, height: 600 });
  const area = page.locator("[data-table-section] > [data-scroll-area]");
  await expect(area).toHaveAttribute("data-horizontal-overflow", /.*/);
  await expect(area).not.toHaveAttribute("data-overflow", /.*/);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("link", { name: "Asset 4" })).toBeVisible();
});

test("a row and what is in it are pressed once each", async ({ page }) => {
  await page.goto(open("layout-resource-pages--in-page"));
  const output = page.locator("output");
  await page.getByRole("button", { name: "Meeting" }).click();
  await expect(output).toHaveText("Opened: link Meeting. Picked: 0");
  await page.getByRole("cell", { name: "Open" }).first().click();
  await expect(output).toHaveText(
    "Opened: link Meeting, row Meeting. Picked: 0",
  );
  await page.getByLabel("Pick Meeting").click();
  await expect(output).toHaveText(
    "Opened: link Meeting, row Meeting. Picked: 1",
  );
});

test("a name that is cut has a tooltip, and the size of the table", async ({
  page,
}) => {
  await page.goto(open("layout-resource-pages--in-page"));
  const [short, long] = [
    page.getByRole("button", { name: "Meeting" }),
    page.getByRole("button", { name: /much too long/ }),
  ];
  await short.hover();
  await expect(short).not.toHaveAttribute("title");
  await long.hover();
  await expect(long).toHaveAttribute(
    "title",
    "A name that is much too long for its column",
  );
  const inside = await long.evaluate((node) => {
    const cell = node.closest("td")!;
    return {
      same: getComputedStyle(node).fontSize === getComputedStyle(cell).fontSize,
      ends:
        node.getBoundingClientRect().right <=
        cell.getBoundingClientRect().right,
    };
  });
  expect(inside).toEqual({ same: true, ends: true });
});

test("a table in a page scrolls neither itself nor its header", async ({
  page,
}) => {
  await page.goto(open("layout-resource-pages--in-page"));
  const view = page.locator("[data-scroll-area=viewport]");
  expect(
    await view.evaluate((node) => node.scrollHeight - node.clientHeight),
  ).toBeLessThanOrEqual(0);
  await expect(page.locator("th").first()).toHaveCSS("position", "static");
});
