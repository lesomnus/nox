import { expect, test } from "@playwright/test";

test("controlled visibility follows external state and reports dismissal requests", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=components-actionmenu--controlled&viewMode=story",
  );
  const trigger = page.getByRole("button", { name: "More", exact: true });
  const menu = page.getByRole("menu", { name: "More", exact: true });
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Open menu", exact: true }).click();
  await expect(menu).toBeVisible();
  await trigger.click();
  await expect(menu).toHaveCount(0);
  await trigger.click();
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Details", exact: true }).click();
  await expect(menu).toHaveCount(0);
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.mouse.click(0, 0);
  await expect(menu).toHaveCount(0);
});

test("row groups scroll with the menu body and skip disabled actions with horizontal keys", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=components-actionmenu--row-actions&viewMode=story",
  );
  const trigger = page.getByRole("button", {
    name: "Row actions",
    exact: true,
  });
  await trigger.click();
  const menu = page.getByRole("menu", { name: "Row actions", exact: true });
  // The reveal runs on the popup/frame ancestors of the scrolling menu.
  await page.locator(".action-menu-popup").evaluate(async (node) => {
    await Promise.all(
      node
        .getAnimations({ subtree: true })
        .filter(
          (animation) => animation.effect?.getTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished.catch(() => {})),
    );
  });
  const row = menu.getByRole("group", { name: "Controls", exact: true });
  const actions = row.getByRole("menuitem");
  const boxes = await actions.evaluateAll((elements) =>
    elements.map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );
  expect(boxes).toHaveLength(3);
  for (const box of boxes) {
    expect(box.y).toBe(boxes[0].y);
    expect(box.width).toBeCloseTo(boxes[0].width, 1);
    expect(Number.isInteger(box.width)).toBe(true);
    expect(Number.isInteger(box.height)).toBe(true);
  }
  await expect(actions.nth(0)).toBeFocused();
  await actions.nth(0).press("ArrowRight");
  await expect(actions.nth(2)).toBeFocused();
  await actions.nth(2).press("ArrowLeft");
  await expect(actions.nth(0)).toBeFocused();
  await expect
    .poll(() =>
      actions.nth(0).evaluate((node) => {
        const ring = getComputedStyle(node, "::before");
        return { inset: ring.top, shadow: ring.boxShadow };
      }),
    )
    .toMatchObject({
      inset: "3px",
      shadow: expect.stringMatching(/0px 0px 0px 3px$/),
    });
  const footer = page.locator('[data-menu-fixed="footer"]');
  const viewport = menu.locator('[data-scroll-area="viewport"]');
  const before = await footer.boundingBox();
  const initialRow = (await row.boundingBox())!;
  await viewport.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  expect((await row.boundingBox())!.y).toBeLessThan(initialRow.y);
  expect(await footer.boundingBox()).toEqual(before);
  await viewport.evaluate((el) => {
    el.scrollTop = 0;
  });
  await actions.nth(2).click();
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.getByRole("status")).toHaveText("Fork");
});

for (const theme of ["dark", "light"]) {
  test(`portaled ActionMenu owns its ${theme} foreground and preserves trigger typography`, async ({
    page,
  }) => {
    await page.goto(
      `/iframe.html?id=components-actionmenu--more&viewMode=story&globals=theme:${theme}`,
    );
    await page.addStyleTag({
      content: "body { color: #000; font: 10px serif; }",
    });
    const trigger = page.getByRole("button", { name: "More", exact: true });
    await trigger.evaluate((node) => {
      node.style.font = "500 15px/1.5 monospace";
      node.style.letterSpacing = "0.3px";
    });
    await trigger.click();
    await page.mouse.move(0, 0);
    const menu = page.getByRole("menu", { name: "More", exact: true });
    const details = menu.getByRole("menuitem", {
      name: "Details",
      exact: true,
    });
    await expect(
      menu.getByRole("menuitem", { name: "Stop", exact: true }),
    ).toHaveCSS(
      "font-weight",
      await details.evaluate((node) => getComputedStyle(node).fontWeight),
    );
    await expect(details).toHaveCSS(
      "color",
      theme === "dark" ? "rgb(237, 237, 237)" : "rgb(18, 18, 18)",
    );
    for (const property of [
      "fontFamily",
      "fontSize",
      "fontWeight",
      "lineHeight",
      "letterSpacing",
    ] as const) {
      const value = await trigger.evaluate(
        (node, property) => getComputedStyle(node)[property],
        property,
      );
      const actual = await details.evaluate(
        (node, property) => getComputedStyle(node)[property],
        property,
      );
      expect(actual).toBe(value);
    }
    await details.click();
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
}

test("More and language menus use separate popups with keyboard navigation", async ({
  page,
}) => {
  await page.goto("/iframe.html?id=components-actionmenu--more&viewMode=story");
  const more = page.getByRole("button", { name: "More", exact: true });
  await more.press("ArrowDown");
  await expect(
    page.getByRole("menuitem", { name: "Details", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("End");
  await expect(
    page.getByRole("menuitem", { name: "Stop", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(more).toBeFocused();

  await page.goto(
    "/iframe.html?id=components-actionmenu--language&viewMode=story",
  );
  const language = page.getByRole("button", { name: "Voice language" });
  await expect(language).toHaveText("English (US)");
  await language.click();
  const current = page.getByRole("menuitemcheckbox", {
    name: "English (US)",
    exact: true,
  });
  await expect(current).toHaveAttribute("aria-checked", "true");
  const triggerBox = await language.boundingBox();
  const menuBox = await page.getByRole("menu").boundingBox();
  expect(menuBox!.y).toBeGreaterThan(triggerBox!.y + triggerBox!.height);
  await page
    .getByRole("menuitemcheckbox", { name: "한국어", exact: true })
    .click();
  await expect(language).toHaveText("한국어");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await language.click();
  await expect(
    page.getByRole("menuitemcheckbox", { name: "한국어", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
});

test("its button is as high as the button beside it", async ({ page }) => {
  await page.goto(
    "/iframe.html?id=components-actionmenu--beside-buttons&viewMode=story",
  );
  await expect(page.locator("[data-size=toolbar] button")).toBeVisible();
  for (const size of ["compact", "default", "large"]) {
    const boxes = await page
      .locator(`[data-size=${size}] button`)
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const { top, height } = node.getBoundingClientRect();
          return { top, height };
        }),
      );
    expect(boxes).toHaveLength(2);
    expect(boxes[1], size).toEqual(boxes[0]);
  }
  const toolbar = page.locator("[data-size=toolbar] button");
  expect((await toolbar.boundingBox())!.height).toBe(24);
});

test("on a phone the menu does not cover the button beside it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await page.goto(
    "/iframe.html?id=components-actionmenu--beside-buttons&viewMode=story",
  );
  // The button of the menu is lower than the one beside it.
  await page
    .locator("[data-size=default]")
    .evaluate(
      (node) =>
        ((node.firstElementChild as HTMLElement).style.minHeight = "56px"),
    );
  await page.getByRole("button", { name: "More, default" }).click();
  const menu = await page.getByRole("menu").boundingBox();
  const add = await page
    .locator("[data-size=default] button")
    .first()
    .boundingBox();
  expect(menu!.y).toBeGreaterThanOrEqual(add!.y + add!.height);
});
