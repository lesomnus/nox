import { expect } from "@playwright/test";
import { test } from "./sparkle-gl";

test.use({
  launchOptions: {
    args: [
      "--no-zygote",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--renderer-process-limit=1",
    ],
  },
});

for (const width of [1280, 320])
  test(`grouped sections remain bounded and centered at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(
      "/iframe.html?id=layout-sectionlayout--default&viewMode=story",
    );
    const layout = page.locator('[data-section-layout="layout"]');
    const group = page
      .getByRole("article", { name: "Workspace", exact: true })
      .locator('[data-section-layout="group"]');
    await expect(
      group.getByRole("region", { name: "Workspace information" }),
    ).toBeVisible();
    const geometry = await group.evaluate((node) => {
      const parent = node.closest('[data-section-layout="layout"]')!,
        box = parent.getBoundingClientRect();
      const css = getComputedStyle(parent),
        groupCSS = getComputedStyle(node);
      return {
        x: box.x,
        width: box.width,
        max: parseFloat(css.getPropertyValue("--ui-section-layout-max-width")),
        outerGap: parseFloat(css.gap),
        innerGap: parseFloat(groupCSS.gap),
        outer: css.getPropertyValue("--ui-section-radius").trim(),
        inner: css.getPropertyValue("--ui-section-inner-radius").trim(),
        corners: Array.from(node.children).map((child) => {
          const s = getComputedStyle(child);
          return [
            s.borderTopLeftRadius,
            s.borderTopRightRadius,
            s.borderBottomRightRadius,
            s.borderBottomLeftRadius,
          ];
        }),
      };
    });
    expect(geometry.width).toBeLessThanOrEqual(geometry.max);
    expect(geometry.x + geometry.width / 2).toBeCloseTo(width / 2, 1);
    expect(geometry.outerGap).toBeGreaterThan(geometry.innerGap);
    expect(geometry.innerGap).toBeGreaterThan(0);
    expect(geometry.corners).toEqual([
      [geometry.outer, geometry.outer, geometry.inner, geometry.inner],
      [geometry.inner, geometry.inner, geometry.inner, geometry.inner],
      [geometry.inner, geometry.inner, geometry.outer, geometry.outer],
    ]);
    await expect(
      group.locator('[data-section-layout="section"]').first(),
    ).toHaveCSS("border-top-width", "0px");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(layout).toBeVisible();
  });

test("standalone sections retain complete rounded surfaces", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=layout-sectionlayout--standalone&viewMode=story",
  );
  const sections = page.locator('[data-section-layout="section"]');
  await expect(sections).toHaveCount(2);
  for (const section of await sections.all()) {
    const corners = await section.evaluate((node) => {
      const s = getComputedStyle(node);
      return [
        s.borderTopLeftRadius,
        s.borderTopRightRadius,
        s.borderBottomRightRadius,
        s.borderBottomLeftRadius,
      ];
    });
    expect(new Set(corners).size).toBe(1);
    expect(parseFloat(corners[0])).toBeGreaterThan(0);
  }
});

test("section headings share typography, button size and edge insets", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto(
    "/iframe.html?id=layout-sectionlayout--headings&viewMode=story",
  );
  const headerGeometry = (title: string) =>
    page.getByRole("heading", { name: title, exact: true }).evaluate((node) => {
      const section = node.closest("section")!.getBoundingClientRect();
      const header = node.parentElement!.getBoundingClientRect();
      const heading = node.getBoundingClientRect();
      const buttons = Array.from(
        node.parentElement!.querySelectorAll("button:not([role])"),
        (button) => button.getBoundingClientRect(),
      );
      return {
        header: {
          height: header.height,
          titleX: heading.left - section.left,
          titleY: heading.top - section.top,
          font: getComputedStyle(node).font,
        },
        top: buttons.at(-1)!.top - section.top,
        right: section.right - buttons.at(-1)!.right,
        widths: buttons.map((button) => button.width),
        gap: buttons[1]!.left - buttons[0]!.right,
      };
    });
  const sharing = await headerGeometry("Sharing");
  expect(await headerGeometry("Revisions")).toEqual(sharing);
  expect(sharing).toMatchObject({ top: 8, right: 8, gap: 8, widths: [48, 32] });
  await expect(
    page.getByRole("heading", { name: "Usage", exact: true }),
  ).toHaveCSS("font-size", "15px");

  const revisions = page.getByRole("region", {
    name: "Revisions",
    exact: true,
  });
  await revisions.evaluate((node) => {
    node.style.setProperty("--ui-section-heading-inset", "10px");
    node.style.setProperty("--ui-section-heading-font-size", "20px");
  });
  expect(await headerGeometry("Revisions")).toMatchObject({
    top: 10,
    right: 10,
  });
  await expect(revisions.getByRole("heading")).toHaveCSS("font-size", "20px");
});

test("conditional sections update the outer silhouette without changing the remaining surface", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=layout-sectionlayout--dynamic-sections&viewMode=story",
  );
  const first = page.getByRole("region", { name: "Information", exact: true });
  const before = (await first.boundingBox())!;
  const radius = await first.evaluate(
    (n) => getComputedStyle(n).borderTopLeftRadius,
  );
  await page.getByRole("button", { name: "Remove last section" }).click();
  await expect(
    page.getByRole("region", { name: "Optional activity" }),
  ).toHaveCount(0);
  await expect(first).toHaveCSS("border-bottom-left-radius", radius);
  expect(await first.boundingBox()).toEqual(before);
  await page.getByRole("button", { name: "Add last section" }).click();
  await expect(
    page.getByRole("region", { name: "Optional activity" }),
  ).toBeVisible();
  expect(
    await first.evaluate((n) => getComputedStyle(n).borderBottomLeftRadius),
  ).not.toBe(radius);
});

test("column alignment and maximum width can be configured independently", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=layout-sectionlayout--start-aligned&viewMode=story",
  );
  const layout = page.locator('[data-section-layout="layout"]');
  const geometry = () =>
    layout.evaluate((node) => {
      const p = node.parentElement!,
        r = node.getBoundingClientRect(),
        b = p.getBoundingClientRect(),
        s = getComputedStyle(p);
      return {
        left: r.left,
        parentLeft: b.left + parseFloat(s.paddingLeft),
        width: r.width,
        available:
          b.width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight),
      };
    });
  const start = await geometry();
  expect(start.left).toBeCloseTo(start.parentLeft, 1);
  expect(start.width).toBeLessThan(start.available);
  await page.goto(
    "/iframe.html?id=layout-sectionlayout--full-width&viewMode=story",
  );
  const full = await geometry();
  expect(full.width).toBeCloseTo(full.available, 1);
});

test("bounded section geometry survives loading, overflow, empty and error states", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=layout-sectionlayout--bounded-sections&viewMode=story",
  );
  const activity = page.getByRole("region", { name: "Activity", exact: true });
  const usage = page.getByRole("region", { name: "Usage", exact: true });
  const heading = activity.getByRole("heading");
  const footer = activity.locator("footer");
  const viewport = activity.locator('[data-scroll-area="viewport"]');
  const geometry = () =>
    Promise.all(
      [activity, usage, heading, footer, viewport].map((node) =>
        node.boundingBox(),
      ),
    );

  for (const size of [
    { width: 1200, height: 960 },
    { width: 320, height: 660 },
  ]) {
    await page.setViewportSize(size);
    await page.getByRole("button", { name: "Loading", exact: true }).click();
    await expect(activity.getByRole("status")).toHaveText("Loading activity…");
    const loading = await geometry();
    expect(loading[0]!.height).toBe(loading[1]!.height);
    expect(loading[0]!.height).toBeCloseTo(size.height * 0.3, 1);
    await page.getByRole("button", { name: "Loaded", exact: true }).click();
    await expect(
      activity.getByText("Event 30", { exact: true }),
    ).toBeAttached();
    await expect(
      usage.getByRole("rowheader", { name: "Project 30" }),
    ).toBeAttached();
    const scrollbar = activity.getByRole("scrollbar", {
      name: "Scroll activity",
    });
    await expect(scrollbar).toBeAttached();
    await expect(
      usage.getByRole("scrollbar", { name: "Scroll usage" }),
    ).toBeAttached();
    await scrollbar.press("End");
    await expect
      .poll(() => viewport.evaluate((node) => node.scrollTop))
      .toBeGreaterThan(0);
    expect(await geometry()).toEqual(loading);
    await page.getByRole("button", { name: "Empty", exact: true }).click();
    await expect(activity.getByText("No activity.")).toBeAttached();
    await expect(scrollbar).toHaveCount(0);
    expect(await geometry()).toEqual(loading);
    await page.getByRole("button", { name: "Error", exact: true }).click();
    await expect(activity.getByRole("alert")).toHaveText(
      "Activity could not load.",
    );
    expect(await geometry()).toEqual(loading);
  }
});

test.describe("action sections", () => {
  test("the full surface renders InkSparkle and preserves native release, focus and disabled behavior", async ({
    page,
  }) => {
    await page.goto(
      "/iframe.html?id=layout-sectionlayout--actions&viewMode=story",
    );
    const action = page.getByRole("button", {
      name: "Run validation",
      exact: true,
    });
    const disabled = page.getByRole("button", {
      name: "Unavailable action",
      exact: true,
    });
    await expect(action).toHaveAttribute("type", "button");
    await expect(action).toHaveAttribute("data-section-layout", "section");
    await expect(action).toHaveAccessibleDescription(
      "The whole section is an action with shared button feedback.",
    );
    await expect(disabled).toBeDisabled();
    await page
      .getByRole("button", { name: "Focus action", exact: true })
      .click();
    await expect(action).toBeFocused();
    const frame = (await action.boundingBox())!;
    const content = action.locator(".button-content");
    const width = (await content.boundingBox())!.width;
    await action.hover({
      position: { x: frame.width - 4, y: frame.height / 2 },
    });
    await page.mouse.down();
    const ink = action.locator("canvas[data-ink-sparkle]").last();
    await expect(ink).toHaveAttribute("data-renderer", "webgl2");
    await expect(ink).toHaveAttribute("data-pressed", "true");
    expect(await ink.boundingBox()).toEqual(frame);
    await expect
      .poll(async () => (await content.boundingBox())!.width)
      .toBeLessThan(width);
    expect(await action.boundingBox()).toEqual(frame);
    await expect(page.getByRole("status")).toHaveText("Actions: 0");
    await page.mouse.up();
    await expect(page.getByRole("status")).toHaveText("Actions: 1");
    await action.focus();
    await page.keyboard.down("Space");
    await expect(page.getByRole("status")).toHaveText("Actions: 1");
    await page.keyboard.up("Space");
    await expect(page.getByRole("status")).toHaveText("Actions: 2");
    await disabled.evaluate((node) => (node as HTMLButtonElement).click());
    await expect(page.getByRole("status")).toHaveText("Actions: 2");
    await expect(disabled.locator("canvas[data-ink-sparkle]")).toHaveCount(0);
  });
});

test("responsive columns inherit only the outside corners and reflow in place", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=layout-sectionlayout--responsive-columns&viewMode=story",
  );
  const group = page.locator(
    '[aria-label="Directory"][data-section-layout="group"]',
  );
  const pair = page.locator('[aria-label="Permissions"]');
  const corners = async () =>
    group.locator("section").evaluateAll((nodes) =>
      nodes.map((node) => {
        const css = getComputedStyle(node);
        return [
          css.borderTopLeftRadius,
          css.borderTopRightRadius,
          css.borderBottomRightRadius,
          css.borderBottomLeftRadius,
        ]
          .map((r) =>
            r === css.getPropertyValue("--ui-section-radius").trim()
              ? "O"
              : r === css.getPropertyValue("--ui-section-inner-radius").trim()
                ? "i"
                : "?",
          )
          .join("");
      }),
    );
  const order = async () =>
    pair.locator("section").evaluateAll((nodes) =>
      nodes.map((node) => {
        const css = getComputedStyle(node);
        return { y: node.getBoundingClientRect().y, radius: css.borderRadius };
      }),
    );
  await expect(group).toBeVisible();
  const wide = ["Oiii", "iiii", "iiiO", "iiii", "iOii", "iiOi"];
  await expect.poll(corners).toEqual(wide);
  const boxes = await group
    .locator(":scope > div")
    .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().width));
  expect(boxes[0] / boxes[1]).toBeCloseTo(2 / 3, 2);
  await page
    .locator('[data-section-layout="layout"]')
    .evaluate((el) => (el.style.width = "640px"));
  await expect
    .poll(corners)
    .toEqual(["OOii", "iiii", "iiii", "iiii", "iiii", "iiOO"]);
  const [bindings, methods] = await order();
  expect(bindings.y).toBeGreaterThan(methods.y);
  expect(bindings.radius).toBe("2px 2px 10px 10px");
  expect(methods.radius).toBe("10px 10px 2px 2px");
  await page
    .locator('[data-section-layout="layout"]')
    .evaluate((el) => (el.style.width = "800px"));
  await expect.poll(corners).toEqual(wide);
  await pair
    .locator("section")
    .last()
    .evaluate((el) => el.remove());
  await expect(pair.locator("section")).toHaveCSS("border-radius", "10px");
  await expect(pair.locator("section")).toHaveCSS("width", "800px");
});
