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
  expect(defaults).toEqual({ header: 32, row: 46, font: "13px", inset: "8px" });
  const title = page.getByText("Project 1", { exact: true });
  const link = page.getByRole("link").first();
  await expect(title).toHaveCSS("font-size", defaults.font);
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
    // The names of the columns are for a screen reader. Only the checkbox is shown.
    const head = page.getByRole("columnheader", { name: "Name" });
    await expect(head).toHaveCount(1);
    expect((await head.boundingBox())!.width).toBe(1);
    await expect(
      page.getByRole("checkbox", { name: "Select all" }),
    ).toBeVisible();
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
    // What is below the name starts where the name starts, in every row.
    const starts = await row.evaluate((node) => {
      const left = (selector: string) => {
        const range = document.createRange();
        range.selectNodeContents(node.querySelector(selector)!);
        return range.getBoundingClientRect().left;
      };
      return [
        left("[data-nox-part=title] a span"),
        left("[data-nox-part=meta]"),
      ];
    });
    expect(Math.abs(starts[0] - starts[1]), `${width}px`).toBeLessThan(1.5);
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
  // The cell of the tag starts where the row does, and the badge is in the middle.
  expect(Math.abs((await top("NB-103")) - (await top("In use")))).toBeLessThan(
    24,
  );
});

test("the lines of a narrow row have dots only between values", async ({
  page,
}) => {
  await page.setViewportSize({ width: 400, height: 700 });
  await open(page, "sorting");
  await expect(page.locator("[data-nox-part=title]").first()).toBeVisible();
  const dots = (name: string) =>
    page
      .getByRole("row")
      .filter({ hasText: name })
      .locator("[data-nox-part=meta]")
      .evaluateAll((cells) =>
        cells
          .filter((cell) => getComputedStyle(cell).display !== "none")
          .map((cell) => getComputedStyle(cell, "::after").content !== "none"),
      );
  expect(await dots("Projector")).toEqual([true, false]);
  // It has no tag.
  expect(await dots("Lens")).toEqual([false]);
});

test("a button in a narrow row shows the other figures", async ({ page }) => {
  await open(page, "details");
  const row = (name: string) => page.getByRole("row").filter({ hasText: name });
  const laptops = row("Laptops");
  const button = laptops.getByRole("button", { name: "Show details" });
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(button).toHaveAccessibleDescription("Laptops");
  const lost = laptops.locator("td").nth(4);
  await expect(lost).toBeHidden();
  const before = (await laptops.boundingBox())!.height;
  // The button does not make a row higher than one without it.
  // The last one has no line below it.
  expect(before - (await row("Racks").boundingBox())!.height).toBe(1);
  await button.click();
  await expect(lost).toBeVisible();
  expect(
    await lost.evaluate((cell) => getComputedStyle(cell, "::before").content),
  ).toContain("Lost");
  await expect(
    laptops.getByRole("button", { name: "Hide details" }),
  ).toBeFocused();
  // Only values that are there, and no button without any.
  await row("Cameras").getByRole("button").click();
  await expect(row("Cameras").locator("td").nth(3)).toBeVisible();
  await expect(row("Cameras").locator("td").nth(4)).toBeHidden();
  await expect(row("Racks").getByRole("button")).toHaveCount(0);
  // In the wide layout every value has its column.
  await page
    .locator("[data-frame]")
    .evaluate((node) => ((node as HTMLElement).style.width = "700px"));
  await expect(page.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("columnheader")).toHaveCount(5);
  await expect(row("Racks").locator("td").nth(2)).toBeVisible();
});

test("a narrow row names its values and leaves out what says nothing", async ({
  page,
}) => {
  await open(page, "named");
  const row = (name: string) => page.getByRole("row").filter({ hasText: name });
  const shown = (name: string) =>
    row(name)
      .locator("td")
      .evaluateAll((cells) =>
        cells
          .filter((cell) => getComputedStyle(cell).display !== "none")
          .slice(1)
          .map((cell) => {
            const name = getComputedStyle(cell, "::before").content;
            return (
              (name === "none" ? "" : name.replaceAll('"', "")) +
              cell.textContent
            );
          }),
      );
  await expect(row("Laptop 13")).toBeVisible();
  expect(
    (await shown("Laptop 13")).map((text) => text.replace(/ +/g, " ")),
  ).toEqual([
    "Lin Wu",
    "Quantity 2",
    "Given 2026-12-31",
    "due 2027-01-05",
    "Receipt Waiting",
  ]);
  expect((await shown("Mina Park")).length).toBe(2);

  // A dot is between two values of a line, and never at its end.
  const dots = await row("Laptop 13")
    .locator("[data-nox-part=meta]:not([data-nox-empty])")
    .evaluateAll((cells) =>
      cells.map((cell, index) => ({
        dot: getComputedStyle(cell, "::after").content !== "none",
        beside:
          index + 1 < cells.length &&
          cells[index + 1]!.getBoundingClientRect().left >
            cell.getBoundingClientRect().left,
      })),
    );
  expect(dots.some((cell, i) => i < dots.length - 1 && !cell.dot)).toBe(true);
  for (const { dot, beside } of dots) expect(dot).toBe(beside);

  // A long title has two lines, and a link below it has no arrow.
  const lines = await row("Mina Park")
    .locator("[data-nox-part=title] [data-cut]")
    .evaluate(
      (node) =>
        node.clientHeight / parseFloat(getComputedStyle(node).lineHeight),
    );
  expect(Math.round(lines)).toBe(2);
  expect(
    await row("Laptop 13")
      .getByRole("link", { name: "Lin Wu" })
      .evaluate((link) => getComputedStyle(link, "::after").display),
  ).toBe("none");

  // One column that sorts is one button. A date starts with the latest.
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await page.getByRole("button", { name: "Given", exact: true }).click();
  const first = page
    .getByRole("table", { name: "Loans" })
    .locator("tbody tr")
    .first();
  await expect(first).toContainText("Laptop 13");
  await page.getByRole("button", { name: "Given, Descending" }).click();
  await expect(first).toContainText("Projector");

  // As a table all values are there, without names, and figures end where their header does.
  await page
    .locator("[data-frame]")
    .evaluate((node) => ((node as HTMLElement).style.width = "900px"));
  await expect(row("Mina Park").locator("td").nth(4)).toBeVisible();
  const [head, cell] = await Promise.all(
    [
      page.getByRole("columnheader", { name: "Quantity" }),
      row("Laptop 13").locator("td").nth(2),
    ].map((at) =>
      at.evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return {
          right: range.getBoundingClientRect().right,
          digits: getComputedStyle(node).fontVariantNumeric,
        };
      }),
    ),
  );
  expect(Math.abs(head!.right - cell!.right)).toBeLessThan(1);
  expect(cell!.digits).toBe("tabular-nums");
});

test("a row grows with its lines, and not for a control", async ({ page }) => {
  await open(page, "two-lines");
  await expect(page.getByText("One line")).toBeVisible();
  const table = page.getByRole("table", { name: "Work" });
  const rows = await table.locator("tbody tr").evaluateAll((rows) =>
    rows.map((row) => {
      const own = row.getBoundingClientRect();
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      const boxes: DOMRect[] = [];
      while (walker.nextNode()) {
        if (walker.currentNode.parentElement!.closest("button")) continue;
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        boxes.push(range.getBoundingClientRect());
      }
      return {
        height: own.height,
        above: Math.min(...boxes.map((box) => box.top)) - own.top,
        below: own.bottom - Math.max(...boxes.map((box) => box.bottom)),
      };
    }),
  );
  const [line, control, detail, caption, badges] = rows;
  expect(line!.height).toBe(46);
  expect(control!.height).toBe(46);
  // 8px to the line of the text. The box of the font is up to 1px higher than the line.
  for (const row of [detail!, caption!, badges!]) {
    expect(row.above).toBeGreaterThanOrEqual(6.9);
    expect(row.below).toBeGreaterThanOrEqual(6.9);
  }
  // The caption is right below the link.
  const gap = await page.getByText("A caption below the link").evaluate(
    (link) =>
      [...document.querySelectorAll("td")]
        .flatMap((cell) => [...cell.querySelectorAll("*")])
        .filter((node) => node.childElementCount === 0)
        .find(
          (node) => node.textContent === "Every 90 days" && !node.closest("a"),
        )!
        .getBoundingClientRect().top - link.getBoundingClientRect().bottom,
  );
  expect(gap).toBeLessThan(6);
});

test("a header sorts, and a menu does in the narrow layout", async ({
  page,
}) => {
  await open(page, "sorting");
  const names = () =>
    page
      .locator("tbody [data-table-row] > :first-child")
      .evaluateAll((cells) => cells.map((cell) => cell.textContent));
  const price = page.getByRole("columnheader", { name: "Price" });
  await expect(
    page.getByRole("columnheader", { name: "Name" }),
  ).toHaveAttribute("aria-sort", "ascending");
  await price.getByRole("button").click();
  await expect(price).toHaveAttribute("aria-sort", "ascending");
  expect(await names()).toEqual(["Lens", "Projector", "Camera"]);
  await price.getByRole("button").click();
  await expect(price).toHaveAttribute("aria-sort", "descending");
  expect(await names()).toEqual(["Camera", "Projector", "Lens"]);
  await expect(page.getByRole("combobox", { name: "Sort by" })).toHaveCount(0);

  await page.setViewportSize({ width: 400, height: 700 });
  const menu = page.getByRole("combobox", { name: "Sort by" });
  await expect(menu).toContainText("Price");
  await menu.click();
  await page.getByRole("option", { name: "Name" }).click();
  expect(await names()).toEqual(["Camera", "Lens", "Projector"]);
  await page.getByRole("button", { name: "Ascending" }).click();
  expect(await names()).toEqual(["Projector", "Lens", "Camera"]);
  await expect(page.getByRole("button", { name: "Descending" })).toBeVisible();
});

test("the text of a table is 13px, and 11px when it is compact", async ({
  page,
}) => {
  const sizes = () =>
    page.getByRole("table", { name: "Assets" }).evaluate((table) => {
      const size = (selector: string) =>
        getComputedStyle(table.querySelector(selector)!).fontSize;
      return [
        size("th"),
        size("tbody td"),
        table.querySelector("th")!.getBoundingClientRect().height,
        table.querySelector("tbody td")!.getBoundingClientRect().height,
      ];
    });
  await open(page, "sorting");
  await expect(page.getByRole("cell", { name: "Lens" })).toBeVisible();
  const [head, cell, headHeight, rowHeight] = await sizes();
  expect([head, cell, headHeight]).toEqual(["12px", "13px", 32]);
  await open(page, "compact");
  await expect(page.getByRole("cell", { name: "Lens" })).toBeVisible();
  expect(await sizes()).toEqual(["11px", "11px", 28, rowHeight]);
});

test("rows are as high while they load, so that a press meets its row", async ({
  page,
}) => {
  const rows = async (story: string, row: string) => {
    await open(page, story);
    await expect(page.locator(row).first()).toBeVisible();
    return page
      .locator(row)
      .evaluateAll((nodes) =>
        nodes
          .slice(0, 4)
          .map((node) => Math.round(node.getBoundingClientRect().top)),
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
