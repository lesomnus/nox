import { expect, test } from "@playwright/test";

const menus = [
  {
    story: "components-actionmenu--more",
    trigger: "More",
    triggerRole: "button",
    popup: ".action-menu-popup",
  },
  {
    story: "components-valuemenu--selection-events",
    trigger: "Effort",
    triggerRole: "combobox",
    popup: ".setting-menu",
  },
  {
    story: "components-checkboxmenu--default",
    trigger: "Log level",
    triggerRole: "button",
    popup: '[role="menu"][aria-label="Log level"]',
  },
] as const;

for (const { story, trigger, triggerRole, popup } of menus) {
  test(`${trigger} fills a narrow viewport and uses its anchored width on wider screens`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 851, height: 720 });
    await page.goto(`/iframe.html?id=${story}&viewMode=story`);
    const control = page.getByRole(triggerRole, { name: trigger, exact: true });
    const menu = page.locator(popup);
    await control.click();
    await expect(menu).toBeVisible();
    const desktop = (await menu.boundingBox())!;
    expect(desktop.width).toBeLessThan(851 - 4);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();

    for (const width of [850, 320]) {
      await page.setViewportSize({ width, height: 720 });
      await control.click();
      await expect(menu).toBeVisible();
      await expect
        .poll(async () => {
          const box = (await menu.boundingBox())!;
          return { left: box.x, right: width - box.x - box.width };
        })
        .toEqual({ left: 2, right: 2 });
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    }
  });
}
