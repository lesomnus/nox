import { expect, test, type Page } from "@playwright/test";
const open = (page: Page, name: string) =>
  page.goto(
    "/iframe.html?id=layout-resource-pages--" + name + "&viewMode=story",
  );
const geometry = (page: Page) =>
  page.locator("#storybook-root table").evaluate((table) => {
    const th = table.querySelector("th")!,
      td = table.querySelector("td")!;
    return {
      header: th.offsetHeight,
      row: td.offsetHeight,
      font: getComputedStyle(td).fontSize,
      inset: getComputedStyle(td).paddingLeft,
    };
  });
test("keeps default table density and stable columns while loading", async ({
  page,
}) => {
  await open(page, "reference");
  const defaults = await geometry(page);
  await open(page, "loading");
  const widths = () =>
    page
      .locator("#storybook-root th")
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getBoundingClientRect().width),
      );
  await expect(page.locator("#storybook-root th")).toHaveCount(3);
  const loading = await widths();
  await open(page, "list");
  await expect(page.getByText("Project 1", { exact: true })).toBeVisible();
  expect(await geometry(page)).toEqual(defaults);
  expect(defaults).toEqual({ header: 28, row: 46, font: "11px", inset: "8px" });
  const title = page.getByText("Project 1", { exact: true });
  const link = page.getByRole("link").first();
  await expect(title).toHaveCSS(
    "font-size",
    await page.evaluate(
      () => getComputedStyle(document.documentElement).fontSize,
    ),
  );
  expect((await link.boundingBox())!.height).toBe(40);
  const cell = page.locator("#storybook-root td").first();
  expect((await link.boundingBox())!.y - (await cell.boundingBox())!.y).toBe(
    2.5,
  );
  await expect(page.locator("#storybook-root td").nth(1)).toHaveCSS(
    "padding-inline-start",
    "4px",
  );
  await expect(page.locator("#storybook-root td").nth(2)).toHaveCSS(
    "padding-inline-end",
    "8px",
  );
  expect(await widths()).toEqual(loading);
  expect(loading[0]).toBe(208);
  expect(loading[2]).toBe(184);
  const toolbar = await page.locator("#storybook-root header").boundingBox();
  expect(toolbar!.height).toBe(42);
  const input = await page.getByRole("search").boundingBox();
  expect(
    Math.abs(input!.x + input!.width / 2 - toolbar!.x - toolbar!.width / 2),
  ).toBeLessThan(1);
  const section = await page.locator("[data-table-section]").boundingBox();
  expect(section!.y - toolbar!.y - toolbar!.height).toBe(8);
  expect(section!.y + section!.height).toBe(page.viewportSize()!.height);
  await page
    .locator("[data-scroll-area=viewport]")
    .first()
    .evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(page.getByText("Project 80", { exact: true })).toBeAttached();
});
test("keeps narrow tables within the page and supports detail and retry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 680 });
  await open(page, "error-state");
  await page.getByRole("button", { name: "Retry" }).click();
  const search = await page.getByRole("search").boundingBox();
  const refresh = await page
    .getByRole("button", { name: "Refresh" })
    .boundingBox();
  expect(search!.x + search!.width).toBeLessThanOrEqual(refresh!.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.getByText("Project 1", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
});

test("keeps the empty state under the actual headers", async ({ page }) => {
  await open(page, "empty");
  await expect(page.getByText("No projects")).toBeVisible();
  await expect(page.getByRole("columnheader")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
});

test("reclaims the navigation width and keeps search between the actions", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, "list");
  const nav = page.getByRole("navigation");
  const toggle = page.getByRole("button", { name: "Menu" });
  const header = page.locator("#storybook-root header");
  await expect(nav).toBeVisible();
  for (const expanded of [true, false]) {
    await expect(toggle).toHaveAttribute("aria-expanded", String(expanded));
    const bar = (await header.boundingBox())!;
    const start = (await toggle.boundingBox())!;
    const search = (await page.getByRole("search").boundingBox())!;
    const end = (await page
      .getByRole("button", { name: "Refresh" })
      .boundingBox())!;
    const section = (await page.locator("[data-table-section]").boundingBox())!;
    expect(bar.x).toBe(expanded ? 57 : 0);
    expect(start.x).toBe(section.x);
    expect(start.x + start.width).toBeLessThanOrEqual(search.x);
    expect(search.x + search.width).toBeLessThanOrEqual(end.x);
    expect(end.x + end.width).toBe(section.x + section.width);
    await toggle.click();
  }
});

test("long details scroll inside the page with equal top and bottom gaps", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await open(page, "long-detail");
  const header = page.locator("#storybook-root header");
  const group = page.locator('[data-section-layout="group"]');
  await expect(group).toBeVisible();
  const bar = (await header.boundingBox())!;
  expect((await group.boundingBox())!.y - bar.y - bar.height).toBe(8);
  const viewport = page.locator('main [data-scroll-area="viewport"]');
  await viewport.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(page.getByText("Milestone 40")).toBeInViewport();
  const bounds = (await group.boundingBox())!;
  expect(640 - bounds.y - bounds.height).toBeCloseTo(8, 0);
  expect(await header.boundingBox()).toEqual(bar);
  expect(
    await page.evaluate(() => [
      document.documentElement.scrollWidth,
      document.documentElement.scrollHeight,
    ]),
  ).toEqual([390, 640]);
});

test("standalone toolbar preserves its own dimensions", async ({ page }) => {
  await page.goto(
    "/iframe.html?id=layout-pagetoolbar--with-actions&viewMode=story",
  );
  const bar = page.locator("#storybook-root header");
  await expect(bar).toHaveCSS("min-height", "40px");
  await expect(bar).toHaveCSS("padding-inline-start", "6px");
  await expect(bar).not.toHaveAttribute("data-centered");
});

test("rows are list items in a narrow place, and a table again in a wide one", async ({
  page,
}) => {
  await open(page, "narrow");
  const frame = page.locator("[data-frame]");
  const resize = (width: number) =>
    frame.evaluate((node, value) => {
      (node as HTMLElement).style.width = `${value}px`;
    }, width);
  const viewport = frame.locator("[data-scroll-area=viewport]");
  const row = page.getByRole("row").filter({ hasText: "NB-103" });
  const top = (text: string) =>
    row
      .getByText(text)
      .first()
      .evaluate((node) => node.getBoundingClientRect().top);
  for (const width of [280, 360, 560]) {
    await resize(width);
    await expect(
      page.getByRole("columnheader", { name: "Name" }),
    ).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Tag" })).toBeHidden();
    expect(
      await viewport.evaluate((node) => node.scrollWidth - node.clientWidth),
      `${width}px`,
    ).toBe(0);
    // The state is beside the name, and the tag below it.
    const [name, state, tag] = [
      await top("A laptop"),
      await top("In use"),
      await top("NB-103"),
    ];
    expect(Math.abs(name - state)).toBeLessThan(12);
    expect(tag).toBeGreaterThan(name + 16);
    await expect(row.getByText("id-3")).toBeHidden();
  }
  // It is still a table for a screen reader.
  await expect(page.getByRole("table", { name: "Assets" })).toBeVisible();
  await expect(row.getByRole("cell")).toHaveCount(6);
  // Changing the arrangement keeps the elements and the focus.
  const link = row.getByRole("link");
  await link.focus();
  await resize(561);
  await expect(page.getByRole("columnheader", { name: "Tag" })).toBeVisible();
  await expect(row.getByText("id-3")).toBeVisible();
  await expect(link).toBeFocused();
  expect(Math.abs((await top("NB-103")) - (await top("In use")))).toBeLessThan(
    12,
  );
});

test("rows are as high while they load, so that a press meets its row", async ({
  page,
}) => {
  const rows = async (story: string, row: string) => {
    await open(page, story);
    await expect(page.locator(row).first()).toBeVisible();
    return page.locator(row).evaluateAll((nodes) =>
      nodes.slice(0, 4).map((node) => {
        const box = node.getBoundingClientRect();
        return [box.top, box.height];
      }),
    );
  };
  const loaded = "tbody [data-table-row]:not([data-status-row])";
  expect(await rows("loading", "[data-skeleton-row]")).toEqual(
    await rows("list", loaded),
  );
  expect(await rows("narrow-loading", "[data-skeleton-row]")).toEqual(
    await rows("narrow", loaded),
  );
});

test("a long list has no size observer for each of its links", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const observe = ResizeObserver.prototype.observe;
    const seen = window as unknown as { links: number };
    seen.links = 0;
    ResizeObserver.prototype.observe = function (target, options) {
      if (target.closest("a")) seen.links++;
      observe.call(this, target, options);
    };
  });
  await open(page, "list");
  await expect(page.getByText("Project 40", { exact: true })).toBeAttached();
  expect(
    await page.evaluate(() => (window as unknown as { links: number }).links),
  ).toBe(0);
  // A press still shrinks a long label by 4px, and not by a share of it.
  const link = page.getByRole("link").first();
  const content = link.locator(".button-content");
  const width = (await content.boundingBox())!.width;
  await link.hover();
  await page.mouse.down();
  try {
    await expect
      .poll(async () => (await content.boundingBox())!.width)
      .toBeCloseTo(width - 4, 1);
  } finally {
    await page.mouse.move(0, 0);
    await page.mouse.up();
  }
});

test("the texts of a table can be in another language", async ({ page }) => {
  await open(page, "translated");
  await expect(page.getByRole("button", { name: "다시 시도" })).toBeVisible();
  await expect(page.getByRole("button", { name: "더 보기" })).toBeVisible();
});

test("a failed table is an alert that can be tried again", async ({ page }) => {
  await open(page, "failed");
  const alert = page.getByRole("alert");
  await expect(alert).toHaveAttribute("data-tone", "danger");
  await expect(alert).toContainText("The assets could not be loaded.");
  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Tries: 1")).toBeVisible();
});

test("the name of a row can open a dialog", async ({ page }) => {
  await open(page, "dialog-rows");
  const name = page.getByRole("button", { name: "Room 1" });
  await expect(name).not.toHaveAttribute("data-arrow");
  await name.press("Enter");
  await expect(page.getByRole("dialog", { name: "Room 1" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(name).toBeFocused();
});
