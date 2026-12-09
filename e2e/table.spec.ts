import { expect, test } from "@playwright/test";

const story = (name: string) =>
  `/iframe.html?id=components-table--${name}&viewMode=story`;

test("native table exposes its caption, row headings and footer", async ({
  page,
}) => {
  await page.goto(story("default"));
  const table = page.getByRole("table", { name: "Project sessions" });
  await expect(table.getByRole("columnheader")).toHaveText([
    "Name",
    "Account",
    "State",
    "Tasks",
  ]);
  await expect(table.getByRole("rowheader")).toHaveText([
    "Design system",
    "API integration",
    "Documentation",
    "Release preparation",
    "Total tasks",
  ]);
  await expect(table.locator("tfoot")).toContainText("28");
  for (const cell of [
    table.locator("tbody th").first(),
    table.locator("tbody td").first(),
  ]) {
    await expect(cell).toHaveCSS("padding-block-start", "2px");
    await expect(cell).toHaveCSS("padding-block-end", "2px");
  }
  for (const group of ["thead", "tbody", "tfoot"]) {
    const cells = table.locator(`${group} tr`).first().locator(":scope > *");
    await expect(cells.first()).toHaveCSS("padding-inline-start", "8px");
    await expect(cells.first()).toHaveCSS("padding-inline-end", "4px");
    await expect(cells.last()).toHaveCSS("padding-inline-start", "4px");
    await expect(cells.last()).toHaveCSS("padding-inline-end", "8px");
  }
  await expect(table.locator("caption")).toHaveCSS(
    "padding-inline-start",
    "8px",
  );
  await expect(table).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(table.locator("thead")).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
});

test("caller-owned selection supports keyboard and mixed select-all without turning rows into click targets", async ({
  page,
}) => {
  await page.goto(story("selectable"));
  const all = page.getByRole("checkbox", { name: "Select all sessions" });
  const first = page.getByRole("checkbox", { name: "Select Design system" });
  await first.focus();
  await first.press("Space");
  await expect(first).toBeChecked();
  await expect(all).toBeChecked({ indeterminate: true });
  await expect(
    page.getByRole("row", { name: /Design system/ }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Selected sessions")).toHaveText("1 selected");
  await page.getByRole("rowheader", { name: "API integration" }).click();
  await expect(page.getByLabel("Selected sessions")).toHaveText("1 selected");
  await all.focus();
  await all.press("Space");
  await expect(page.getByLabel("Selected sessions")).toHaveText("4 selected");
  await all.press("Space");
  await expect(page.getByLabel("Selected sessions")).toHaveText("0 selected");
});

test("bounded table keeps headings visible while its scrollbar moves rows", async ({
  page,
}) => {
  await page.goto(story("scrolling"));
  const region = page.getByRole("region", { name: "Session list" });
  const header = region.locator("thead");
  const before = (await header.boundingBox())!;
  const bar = page.getByRole("scrollbar", { name: "Scroll sessions" });
  await bar.focus();
  await bar.press("End");
  await expect
    .poll(async () => Number(await bar.getAttribute("aria-valuenow")))
    .toBeGreaterThan(0);
  await expect
    .poll(async () => (await header.boundingBox())!.y)
    .toBeCloseTo(before.y, 0);
  await expect(
    region.getByRole("cell", { name: "Release preparation 32", exact: true }),
  ).toBeInViewport();
});

test("narrow table scrolls horizontally inside its region", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto(story("horizontal-overflow"));
  const viewport = page.locator('[data-scroll-area="viewport"]');
  const sizes = await viewport.evaluate((node) => ({
    width: node.clientWidth,
    scroll: node.scrollWidth,
  }));
  expect(sizes.scroll).toBeGreaterThan(sizes.width);
  const bar = page.getByRole("scrollbar", { name: "Scroll horizontally" });
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAttribute("aria-orientation", "horizontal");
  await expect(
    page.locator('[data-scroll-area="horizontal-handle"]'),
  ).toHaveCSS("opacity", "0.7");
  await bar.focus();
  await bar.press("End");
  await expect
    .poll(() => viewport.evaluate((node) => node.scrollLeft))
    .toBeGreaterThan(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await bar.press("Home");
  await expect.poll(() => viewport.evaluate((node) => node.scrollLeft)).toBe(0);
  const thumbBox = (await bar.boundingBox())!;
  const railBox = (await page
    .locator('[data-scroll-area="horizontal-rail"]')
    .boundingBox())!;
  await page.mouse.move(
    thumbBox.x + thumbBox.width / 2,
    thumbBox.y + thumbBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    railBox.x + railBox.width,
    thumbBox.y + thumbBox.height / 2,
  );
  await page.mouse.up();
  await expect
    .poll(() =>
      viewport.evaluate(
        (node) => node.scrollWidth - node.clientWidth - node.scrollLeft,
      ),
    )
    .toBeLessThan(1);
});

test("a table section fills its slot without stretching short rows", async ({
  page,
}) => {
  await page.goto(story("filled-section"));
  const section = page.getByRole("region", { name: "Project sessions" });
  const area = section.getByRole("region", { name: "Session list" });
  const table = area.getByRole("table", { name: "Sessions" });
  const viewport = area.locator('[data-scroll-area="viewport"]');
  const header = table.getByRole("columnheader").first();
  const footer = section.locator("footer");
  await expect(table.locator("tbody tr")).toHaveCount(32);
  const frame = (await area.boundingBox())!;
  const sectionBox = (await section.boundingBox())!;
  const headingY = (await header.boundingBox())!.y;
  const footerY = (await footer.boundingBox())!.y;
  expect(frame.x).toBe(sectionBox.x);
  expect(frame.width).toBe(sectionBox.width);
  expect(frame.y + frame.height).toBeLessThanOrEqual(footerY);
  expect(footerY - frame.y - frame.height).toBeLessThan(frame.height);
  const rowHeight = (await table.locator("tbody tr").first().boundingBox())!
    .height;

  const scrollbar = area.getByRole("scrollbar", { name: "Scroll sessions" });
  await scrollbar.press("End");
  await expect
    .poll(() => viewport.evaluate((node) => node.scrollTop))
    .toBeGreaterThan(0);
  expect((await header.boundingBox())!.y).toBeCloseTo(headingY, 0);
  expect((await footer.boundingBox())!.y).toBe(footerY);

  await section.getByRole("button", { name: "Show fewer sessions" }).click();
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await expect(scrollbar).toHaveCount(0);
  expect(await area.boundingBox()).toEqual(frame);
  expect((await table.locator("tbody tr").first().boundingBox())!.height).toBe(
    rowHeight,
  );
  expect((await footer.boundingBox())!.y).toBe(footerY);
});

test("table loading keeps column placeholders hidden from assistive technology", async ({
  page,
}) => {
  await page.goto(story("loading"));
  const table = page.getByRole("table", { name: "Sessions" });
  await expect(table).toHaveAttribute("aria-busy", "true");
  await expect(table.locator("tbody tr")).toHaveCount(5);
  await expect(table.getByRole("cell")).toHaveCount(20);
  await expect(page.getByRole("status")).toHaveText("Loading sessions…");
  await expect(table.locator("tbody")).toHaveText("");
});
