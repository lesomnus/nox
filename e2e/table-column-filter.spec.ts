import { expect, test } from "@playwright/test";
test("a column filter applies the highlighted result, remembers it and clears", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=components-tablecolumnfilter--local&viewMode=story",
  );
  const trigger = page.getByRole("button", { name: "Filter by owner" });
  const input = page.getByRole("combobox");
  const rows = page.getByRole("table").locator("tbody tr");
  await trigger.click();
  await expect(input).toBeFocused();
  await input.fill("a");
  await input.press("ArrowDown");
  await input.press("ArrowDown");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(trigger).toHaveAttribute("aria-pressed", "true");
  await expect(rows).toHaveText(["Sam Lee"]);
  await trigger.click();
  await expect(input).toHaveValue("");
  await expect(page.getByRole("option")).toHaveText(["Sam Lee"]);
  await input.press("Escape");
  await expect(input).toHaveCount(0);
  await expect(rows).toHaveCount(1);
  await trigger.click();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(trigger).toHaveAttribute("aria-pressed", "false");
  await expect(rows).toHaveCount(3);
  await trigger.click();
  await input.fill("Taylor");
  await expect(
    page.getByRole("button", { name: "Apply", exact: true }),
  ).toBeDisabled();
  await input.fill("Alex");
  await input.press("Enter");
  await expect(rows).toHaveText(["Alex Kim"]);
});
