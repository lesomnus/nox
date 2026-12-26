import type { Page } from "@playwright/test";
import { expect, test } from "./studio";

/** Closes the open dialog and tells what could still take a click meant for the page. */
const close = (page: Page, how: "Escape" | "button") =>
  page.evaluate(async (how) => {
    const dialog = document.querySelector<HTMLDialogElement>("dialog:modal")!;
    if (how === "button")
      [...dialog.querySelectorAll("button")]
        .find((b) => /^(Close|Cancel)$/.test(b.textContent!.trim()))!
        .click();
    else dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    return document.querySelectorAll("dialog:modal").length;
  }, how);

test("every dialog gives the page back as soon as it is closed", async ({
  studio,
  page,
}) => {
  const dialog = page.getByRole("dialog");
  const opened = async (name: string) => {
    await expect(dialog).toHaveAccessibleName(name);
    // The whole way in, so that there is something to fade out.
    await dialog.evaluate((node) =>
      Promise.all(
        node.getAnimations({ subtree: true }).map((a) => a.finished),
      ).then(() => {}),
    );
  };
  for (const how of ["Escape", "button"] as const) {
    await page.locator(".viewport").focus();
    await page.keyboard.press("?");
    await opened("Keyboard shortcuts");
    expect(await close(page, how)).toBe(0);

    await page.getByRole("button", { name: "Add a preview state…" }).click();
    await opened("Preview states");
    expect(await close(page, how)).toBe(0);

    await page.locator(".viewport").focus();
    await page.keyboard.press("Control+o");
    await page.getByRole("option", { name: "New screen…" }).click();
    await opened("New screen");
    expect(await close(page, how)).toBe(0);
  }

  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+o");
  await opened("Open file");
  expect(await close(page, "Escape")).toBe(0);

  // A click right after a dialog closes selects a layer.
  await page.keyboard.press("?");
  await opened("Keyboard shortcuts");
  const row = (await studio.layers().nth(2).boundingBox())!;
  await page.keyboard.press("Escape");
  await page.mouse.click(row.x + row.width / 2, row.y + row.height / 2);
  await expect(studio.layers().nth(2)).toHaveAttribute("aria-selected", "true");

  // Menus are not modal, so there is nothing that could stay in the way.
  await studio.layers().nth(2).click({ button: "right" });
  await expect(page.getByRole("menu")).toBeVisible();
  expect(await page.locator("dialog:modal").count()).toBe(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
});
