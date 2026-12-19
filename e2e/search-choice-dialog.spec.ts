import { expect, test } from "@playwright/test";
test("search dialog has stable geometry, skips disabled results and restores recent values", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=components-searchchoicedialog--members&viewMode=story",
  );
  const open = page.getByRole("button", { name: "Add member" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Add member" });
  const input = dialog.getByRole("combobox");
  await expect(input).toBeFocused();
  const surface = dialog.getByRole("search");
  await expect(surface).toHaveCSS("box-shadow", "none");
  expect(
    await surface.evaluate(
      (node) => getComputedStyle(node, "::before").content,
    ),
  ).toBe("none");
  const controls = input.locator("..");
  await expect(controls.locator(":scope > svg")).toBeVisible();
  await expect(input).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(controls).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(controls).toHaveCSS("margin", "4px");
  await expect(controls).toHaveCSS("border-radius", "7px");
  await expect(controls).toHaveCSS("height", "32px");
  const border = await surface.evaluate(
    (node) => getComputedStyle(node).borderColor,
  );
  await input.blur();
  await expect(controls).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(surface).toHaveCSS("border-color", border);
  await input.focus();
  await expect(dialog.getByRole("option")).toHaveCount(0);
  const height = await dialog.evaluate((node) => node.clientHeight);
  await input.fill("m");
  await expect(dialog.getByRole("option").first()).toBeDisabled();
  await expect(dialog.getByRole("scrollbar")).toBeVisible();
  expect(await dialog.evaluate((node) => node.clientHeight)).toBe(height);
  await input.press("ArrowDown");
  await expect(dialog.getByRole("option", { selected: true })).toHaveText(
    "Alex Martin",
  );
  await input.press("Enter");
  await expect(dialog).toHaveCount(0);
  await open.click();
  await expect(input).toHaveValue("");
  await expect(dialog.getByRole("option")).toHaveText(["Alex Martin"]);
  await input.fill("missing");
  await expect(dialog.getByRole("status")).toHaveText("No matches");
  expect(await dialog.evaluate((node) => node.clientHeight)).toBe(height);
  await input.press("Escape");
  await expect(dialog).toHaveCount(0);
});
