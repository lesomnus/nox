import { expect, test } from "@playwright/test";

async function footerSpacing(popup: import("@playwright/test").Locator) {
  return popup.evaluate((menu) => {
    const viewport = menu.querySelector<HTMLElement>(
      '[data-scroll-area="viewport"]',
    )!;
    const last = viewport.querySelectorAll(
      '[role="menuitem"], [role="option"]',
    );
    const footer = menu.querySelector('[data-menu-fixed="footer"]')!;
    const divider = footer.getBoundingClientRect().top;
    return {
      viewportGap: divider - viewport.getBoundingClientRect().bottom,
      itemGap: divider - last[last.length - 1].getBoundingClientRect().bottom,
      expected: parseFloat(
        getComputedStyle(menu).getPropertyValue("--ui-menu-divider-gap"),
      ),
    };
  });
}

for (const kind of ["actions", "values", "search"] as const) {
  for (const height of [720, 360]) {
    test(`${kind} fixed regions stay visible through scrolling and preserve control focus at height ${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 800, height });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(
        `/iframe.html?id=menus-features--${kind === "search" ? "fixed-search-regions" : "fixed-regions"}&viewMode=story`,
      );
      const trigger =
        kind === "actions"
          ? page.getByRole("button", { name: "Fixed actions", exact: true })
          : page.getByRole("combobox", { name: "Fixed values", exact: true });
      await trigger.click();
      const popup = page.locator(
        kind === "actions" ? ".action-menu-popup" : ".setting-menu",
      );
      const header = popup.locator('[data-menu-fixed="header"]');
      const footer = popup.locator('[data-menu-fixed="footer"]');
      await expect(header).toBeVisible();
      await expect(footer).toBeVisible();
      const before = {
        header: await header.boundingBox(),
        footer: await footer.boundingBox(),
      };
      const viewport = popup.locator('[data-scroll-area="viewport"]');
      await expect(viewport).toHaveCSS("border-radius", "0px");
      await expect
        .poll(() =>
          viewport.evaluate((el) => el.scrollHeight > el.clientHeight),
        )
        .toBe(true);
      if (kind === "actions") {
        const first = viewport.getByRole("menuitem").first();
        const headerBottom = before.header!.y + before.header!.height;
        const gap = await popup.evaluate((menu) =>
          parseFloat(
            getComputedStyle(menu).getPropertyValue("--ui-menu-divider-gap"),
          ),
        );
        expect((await viewport.boundingBox())!.y).toBeCloseTo(headerBottom, 1);
        expect((await first.boundingBox())!.y - headerBottom).toBeCloseTo(
          gap,
          1,
        );
        await viewport.evaluate((el, gap) => {
          el.scrollTop = gap;
        }, gap);
        await expect
          .poll(async () => (await first.boundingBox())!.y)
          .toBeCloseTo(headerBottom, 1);
      }
      await viewport.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await expect
        .poll(() => viewport.evaluate((el) => el.scrollTop))
        .toBeGreaterThan(0);
      expect(await header.boundingBox()).toEqual(before.header);
      expect(await footer.boundingBox()).toEqual(before.footer);
      if (kind === "actions") {
        const { viewportGap, itemGap, expected } = await footerSpacing(popup);
        expect(viewportGap).toBeCloseTo(0, 1);
        expect(itemGap).toBeCloseTo(expected, 0);
      }
      const bounds = (await popup.boundingBox())!;
      expect(bounds.y).toBeGreaterThanOrEqual(0);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(height + 1);
      const toggle = popup.getByRole("button", {
        name: "Keep open toggle",
        exact: true,
      });
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
      await expect(popup).toBeVisible();
      await page.keyboard.press("ArrowDown");
      await expect(toggle).toBeFocused();
      const input = popup.getByRole("textbox", { name: "Pinned filter" });
      await input.fill("Header text");
      await input.press("Home");
      await expect(input).toBeFocused();
      expect(
        await input.evaluate((el: HTMLInputElement) => el.selectionStart),
      ).toBe(0);
      await input.press("Escape");
      await expect(popup).toHaveCount(0);
      await expect(trigger).toBeFocused();
    });
  }
}

test("a short menu keeps the same gap before its footer without scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 720 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(
    "/iframe.html?id=menus-features--fixed-search-regions&viewMode=story",
  );
  await page
    .getByRole("combobox", { name: "Fixed values", exact: true })
    .click();
  const popup = page.locator(".setting-menu");
  await popup
    .getByRole("combobox", { name: "Search Fixed values" })
    .fill("Preset 40");
  await expect(popup.getByRole("option")).toHaveCount(1);
  await expect(popup).not.toHaveClass(/\bopens-up\b/);
  await expect(popup.getByRole("scrollbar")).toHaveCount(0);
  const { viewportGap, itemGap, expected } = await footerSpacing(popup);
  expect(viewportGap).toBeCloseTo(0, 1);
  expect(itemGap).toBeCloseTo(expected, 0);
});
