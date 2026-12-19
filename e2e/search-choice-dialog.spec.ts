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
