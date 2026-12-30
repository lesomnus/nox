import { expect, test, type Locator, type Page } from "@playwright/test";

const story = (page: Page, id: string, width?: number) =>
  page.goto(
    `/iframe.html?id=${id}&viewMode=story${width ? `&args=width:${width}` : ""}`,
  );
const box = async (locator: Locator) => (await locator.boundingBox())!;
const resize = (page: Page, width: number) =>
  page.locator("[data-frame]").evaluate((node, width) => {
    (node as HTMLElement).style.width = `${width}px`;
  }, width);
const tracks = (grid: Locator) =>
  grid.evaluate((node) =>
    getComputedStyle(node).gridTemplateColumns.split(" ").map(parseFloat),
  );
/** Nothing may stick out of the frame, including clipped or scrollable parts. */
const overflow = (page: Page) =>
  page.locator("[data-frame]").evaluate((frame) => {
    const right = frame.getBoundingClientRect().right;
    return [...frame.querySelectorAll<HTMLElement>("*")]
      .filter((node) => node.getBoundingClientRect().right > right + 0.5)
      .map((node) => node.outerHTML.slice(0, 100));
  });

for (const width of [320, 480, 960]) {
  test.describe(`${width}px container`, () => {
    test.use({ viewport: { width: Math.max(width + 40, 400), height: 800 } });

    test("a flexible title gives way to a fixed action", async ({ page }) => {
      await story(page, "primitives-stack--fixed-action", width);
      const action = await box(page.getByTestId("action"));
      const title = page.getByRole("heading");
      const frame = await box(page.locator("[data-frame]"));
      expect(action.width).toBe(96);
      expect(action.x + action.width).toBeCloseTo(frame.x + width - 12, 1);
      expect((await box(title)).width).toBeCloseTo(width - 24 - 96 - 8, 1);
      expect(
        await title.evaluate((node) => node.scrollWidth > node.clientWidth),
      ).toBe(width < 960);
      expect(await overflow(page)).toEqual([]);
    });

    test("fill always takes its share and flexible hugs short content", async ({
      page,
    }) => {
      await story(page, "primitives-stack--expanded-and-flexible", width);
      const item = (row: string, index: number, child: number) =>
        box(
          page
            .locator(`[data-row=${row}]`)
            .nth(index)
            .locator("> *")
            .nth(child),
        );
      const share = width - 96 - 8;
      expect((await item("fill", 0, 0)).width).toBeCloseTo(share, 1);
      expect((await item("flexible", 0, 0)).width).toBeLessThan(80);
      for (const [row, index] of [
        ["fill", 0],
        ["fill", 1],
        ["flexible", 0],
        ["flexible", 1],
      ] as const) {
        expect((await item(row, index, 0)).width).toBeLessThanOrEqual(
          share + 0.5,
        );
        expect((await item(row, index, 1)).width).toBe(96);
      }
      expect(await overflow(page)).toEqual([]);
    });

    test("fill siblings divide space 1:2 within their minimum", async ({
      page,
    }) => {
      await story(page, "primitives-stack--ratio", width);
      const [first, second] = await Promise.all(
        [0, 1].map((n) => box(page.locator("[data-frame] > div > *").nth(n))),
      );
      // Padding is reserved before the remaining space is divided.
      const share = 24 + (width - 8 - 48) / 3;
      expect(first.width).toBeCloseTo(Math.max(140, share), 1);
      expect(first.width + second.width).toBeCloseTo(width - 8, 1);
    });

    test("tags wrap with separate gaps as they are added and removed", async ({
      page,
    }) => {
      await story(page, "primitives-stack--wrapping-tags", width);
      const add = page.getByRole("button", { name: "Add tag" });
      for (let i = 0; i < 12; i++) await add.click();
      const tags = page.getByRole("listitem");
      await expect(tags).toHaveCount(18);
      const boxes = await Promise.all((await tags.all()).map(box));
      for (let i = 1; i < boxes.length; i++) {
        const [previous, next] = [boxes[i - 1], boxes[i]];
        if (next.y === previous.y)
          expect(next.x - previous.x - previous.width).toBeCloseTo(6, 1);
        else expect(next.y - previous.y - previous.height).toBeCloseTo(12, 1);
      }
      expect(new Set(boxes.map((tag) => tag.y)).size).toBeGreaterThan(1);
      expect(await overflow(page)).toEqual([]);
      const remove = page.getByRole("button", { name: "Remove tag" });
      for (let i = 0; i < 17; i++) await remove.click();
      await expect(tags).toHaveCount(1);
    });

    test("fields stack only below 480px", async ({ page }) => {
      await story(page, "primitives-grid--fields-below", width);
      const grid = page.getByTestId("grid");
      expect(await tracks(grid)).toEqual(
        width < 480 ? [width] : [(width - 12) / 2, (width - 12) / 2],
      );
      expect(await overflow(page)).toEqual([]);
    });

    test("1:2 tracks ignore the length of their content", async ({ page }) => {
      await story(page, "primitives-grid--one-to-two", width);
      const [first, second] = await tracks(page.getByTestId("grid"));
      expect(second / first).toBeCloseTo(2, 2);
      expect(first + second + 12).toBeCloseTo(width, 1);
      expect(await overflow(page)).toEqual([]);
    });

    test("spans and explicit cells fit every breakpoint", async ({ page }) => {
      await story(page, "primitives-grid--placement", width);
      const grid = page.getByTestId("grid");
      const count = { 320: 1, 480: 2, 960: 4 }[width]!;
      expect(await tracks(grid)).toHaveLength(count);
      await page.getByRole("button", { name: "Add item" }).click();
      const cells = grid.locator("> *");
      await expect(cells).toHaveCount(6);
      const boxes = await Promise.all((await cells.all()).map(box));
      // No two cells may overlap, even when explicit positions collapse.
      boxes.forEach((a, i) =>
        boxes.slice(i + 1).forEach((b) => {
          expect(
            a.x + a.width <= b.x + 0.5 ||
              b.x + b.width <= a.x + 0.5 ||
              a.y + a.height <= b.y + 0.5 ||
              b.y + b.height <= a.y + 0.5,
          ).toBe(true);
        }),
      );
      expect(boxes[1].x).toBeCloseTo(boxes[0].x, 1);
      expect(boxes[1].y).toBeGreaterThan(boxes[0].y);
      expect(await overflow(page)).toEqual([]);
    });

    test("bounded content follows the parent's width", async ({ page }) => {
      await story(
        page,
        "primitives-box-container-divider-and-icon--bounded-content",
        width,
      );
      const frame = await box(page.locator("[data-frame]"));
      const content = await box(page.getByTestId("content"));
      const gutter = Math.min(36, Math.max(12, width * 0.04));
      expect(content.width).toBeCloseTo(Math.min(480, width - 2 * gutter), 1);
      expect(content.x + content.width / 2).toBeCloseTo(frame.x + width / 2, 1);
    });
  });
}

test("switching columns keeps the input, its value, selection and focus", async ({
  page,
}) => {
  const errors: string[] = [];
  await page.addInitScript(() =>
    addEventListener("error", (event) =>
      console.error("window:" + event.message),
    ),
  );
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await story(page, "primitives-grid--fields-below", 700);
  const grid = page.getByTestId("grid");
  const input = page.getByLabel("Display name");
  await input.fill("Lin Park-Rivera");
  await input.evaluate((node: HTMLInputElement) => {
    node.dataset.same = "yes";
    node.setSelectionRange(2, 5);
  });
  for (const width of [479, 480, 320, 960, 400]) {
    await resize(page, width);
    await expect
      .poll(async () => (await tracks(grid)).length)
      .toBe(width < 480 ? 1 : 2);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("Lin Park-Rivera");
    await expect(input).toHaveAttribute("data-same", "yes");
    expect(
      await input.evaluate((node: HTMLInputElement) => [
        node.selectionStart,
        node.selectionEnd,
      ]),
    ).toEqual([2, 5]);
  }
  expect(errors).toEqual([]);
});

test("never paints a stale arrangement on mount or while resizing", async ({
  page,
}) => {
  // An intersection observer that starts in a frame callback reports the boxes of
  // that same frame, after its layout and resize notifications and just before its
  // paint. A task cannot tell: it can run after a change and before the next frame,
  // and reading a style there computes a layout that is never painted.
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    const frame = () => {
      const grid = document.querySelector('[data-testid="grid"]');
      if (grid) {
        const parts = [grid, grid.children[0], grid.children[1]];
        const observer = new IntersectionObserver((entries) => {
          observer.disconnect();
          const [all, first, second] = parts.map(
            (part) =>
              entries.find(({ target }) => target === part)!.boundingClientRect,
          );
          seen.push(`${all.width}:${first.top === second.top ? 2 : 1}`);
        });
        for (const part of parts) observer.observe(part);
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await story(page, "primitives-grid--fields-below", 320);
  await expect(page.getByTestId("grid")).toBeVisible();
  await page.locator("[data-frame]").evaluate(async (node) => {
    const frame = () => new Promise(requestAnimationFrame);
    // A change comes from a frame callback, or from a task between two frames.
    for (const between of [false, true])
      for (const width of [700, 400, 480, 479, 900, 300]) {
        if (between) await new Promise((resolve) => setTimeout(resolve));
        (node as HTMLElement).style.width = `${width}px`;
        for (let i = 0; i < 3; i++) await frame();
      }
  });
  const seen = await page.evaluate(
    () => (window as unknown as { seen: string[] }).seen,
  );
  expect(new Set(seen.map((entry) => entry.split(":")[0])).size).toBe(7);
  for (const entry of seen) {
    const [width, columns] = entry.split(":").map(Number);
    expect(columns, entry).toBe(width < 480 ? 1 : 2);
  }
});

test("a stack applies several breakpoints from widest to narrowest", async ({
  page,
}) => {
  await story(page, "primitives-stack--direction-below", 600);
  const stack = page.getByTestId("stack");
  await expect(stack).toHaveCSS("flex-direction", "row");
  await expect(stack).toHaveCSS("gap", "12px");
  await resize(page, 400);
  await expect(stack).toHaveCSS("flex-direction", "column");
  await expect(stack).toHaveCSS("gap", "8px");
  await expect(stack).toHaveCSS("align-items", "stretch");
  await resize(page, 300);
  await expect(stack).toHaveCSS("flex-direction", "column");
  await expect(stack).toHaveCSS("gap", "4px");
  // Fill moves to the new axis without changing the child.
  expect((await box(page.getByLabel("Channel"))).width).toBeCloseTo(300, 0);
  expect(await overflow(page)).toEqual([]);
});

test("badges follow their corner when the photo changes size", async ({
  page,
}) => {
  await story(page, "primitives-layer--badge-over-photo", 360);
  for (const width of [360, 240, 640]) {
    await resize(page, width);
    const photo = await box(page.getByTestId("photo"));
    const badge = await box(page.getByTestId("badge"));
    expect(photo.width / photo.height).toBeCloseTo(16 / 9, 1);
    expect(photo.x + photo.width - badge.x - badge.width).toBeCloseTo(12, 0);
    expect(photo.y + photo.height - badge.y - badge.height).toBeCloseTo(12, 0);
  }
  const avatar = await box(page.getByTestId("avatar"));
  expect(avatar.width).toBe(64);
  expect(avatar.height).toBe(64);
});

test("layer anchors reach every edge and center", async ({ page }) => {
  await story(page, "primitives-layer--anchors", 480);
  const layer = await box(page.getByTestId("layer"));
  for (const name of ["top", "left", "center", "right", "bottom-right"]) {
    const item = await box(page.locator(`[data-anchor="${name}"]`));
    const x = name.includes("left") ? 0 : name.includes("right") ? 1 : 0.5;
    const y = name.includes("top") ? 0 : name.includes("bottom") ? 1 : 0.5;
    expect(item.x - layer.x).toBeCloseTo((layer.width - item.width) * x, 0);
    expect(item.y - layer.y).toBeCloseTo((layer.height - item.height) * y, 0);
  }
});

test("text clamps lines and one child can align itself", async ({ page }) => {
  await story(page, "primitives-text--overflow", 320);
  const clamp = page.getByTestId("clamp");
  const line = await clamp.evaluate((node) =>
    parseFloat(getComputedStyle(node).lineHeight),
  );
  expect((await box(clamp)).height).toBeCloseTo(line * 2, 0);
  expect((await box(page.getByTestId("truncate"))).height).toBeCloseTo(line, 0);
  await story(page, "primitives-stack--align-self", 320);
  const stretch = await box(page.getByText("Stretch"));
  const end = await box(page.getByText("End", { exact: true }));
  expect(stretch.height).toBe(120);
  expect(end.y + end.height).toBeCloseTo(stretch.y + 120, 1);
});

test("host classes and inline styles override primitives", async ({ page }) => {
  await story(page, "primitives-box-container-divider-and-icon--surfaces", 480);
  const surface = page.getByText("Tokens", { exact: true });
  await expect(surface).toHaveCSS("padding", "12px");
  await page.addStyleTag({ content: ".host { padding: 3px }" });
  await surface.evaluate((node) => node.classList.add("host"));
  await expect(surface).toHaveCSS("padding", "3px");
  await surface.evaluate((node) => {
    node.style.padding = "5px";
  });
  await expect(surface).toHaveCSS("padding", "5px");
  // An unset prop must not inherit the parent's value.
  await surface.evaluate((node) =>
    node.append(Object.assign(document.createElement("i"), { id: "child" })),
  );
  await expect(page.locator("#child")).toHaveCSS("padding", "0px");
});

test("a stretched Section and Progress keep their shape", async ({ page }) => {
  await story(page, "layout-primitives--stretched");
  const heading = await box(page.getByRole("heading", { name: "Title" }));
  const row = await box(page.getByText("One", { exact: true }));
  expect(row.y - heading.y).toBeLessThan(40);
  expect(
    (await box(page.getByRole("progressbar", { name: "Progress" }))).height,
  ).toBeLessThan(30);
});

test("a sticky header stays at the top with its offset", async ({ page }) => {
  await story(page, "layout-primitives--sticky-bar");
  const frame = page.locator("[data-frame]");
  await frame.evaluate((node) => node.scrollTo(0, 400));
  const header = page.getByText("Header", { exact: true });
  const top = (await box(header)).y - (await box(frame)).y;
  expect(top).toBeCloseTo(8, 0);
  await expect(header).toHaveCSS("border-bottom-width", "1px");
  await expect(header).toHaveCSS("border-top-width", "0px");
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(12);
  await expect(page.getByRole("list")).toHaveCSS("row-gap", "64px");
  await expect(page.getByRole("list")).toHaveCSS("padding-left", "0px");
});
