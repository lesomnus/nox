import { expect, test } from "@playwright/test";

const story = "/iframe.html?id=components-comment--discussion&viewMode=story";

test("reactions share selection state between the menu and the comment", async ({
  page,
}) => {
  await page.goto(story);
  const comment = page.getByRole("article", { name: "Mina" });
  await comment.hover();
  const picker = comment.getByRole("button", { name: "React", exact: true });
  await picker.click();
  const choice = page.getByRole("menuitemcheckbox", { name: "React with 🎉" });
  await expect(choice).toHaveAttribute("aria-checked", "false");
  await choice.click();
  await expect(picker).toBeFocused();
  const pill = comment.getByRole("button", { name: "React with 🎉" });
  await expect(pill).toHaveAttribute("aria-pressed", "true");
  await expect(pill).toHaveText("🎉 1");
  await comment.hover();
  await picker.click();
  await expect(choice).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(picker).toBeFocused();
  await pill.click();
  await expect(pill).toHaveCount(0);
  await expect(
    comment.getByRole("button", { name: "React with 👍" }),
  ).toHaveText("👍 2");
});

test("the host controls the reply thread, formatting and submission", async ({
  page,
}) => {
  await page.goto(story);
  const comment = page.getByRole("article", { name: "Mina" });
  await expect(page.getByRole("article")).toHaveCount(1);
  await comment.hover();
  const reply = comment.getByRole("button", { name: "Reply", exact: true });
  await reply.click();
  const field = page.getByRole("textbox", { name: "Write a reply" });
  await expect(field).toBeFocused();
  await expect(page.getByRole("article", { name: "Alex" })).toContainText(
    "@Mina",
  );
  await field.fill("  ");
  await expect(page.getByRole("button", { name: "Send reply" })).toBeDisabled();
  await field.fill("Looks good!");
  await field.press("Escape");
  await expect(field).toHaveCount(0);
  await comment.hover();
  await reply.click();
  await expect(field).toHaveValue("Looks good!");
  await field.selectText();
  await field.press("Tab");
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  await expect(toolbar.getByRole("button", { name: "Bold" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(toolbar.getByRole("button", { name: "Italic" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue("_Looks good!_");
  await field.press("Control+Enter");
  await expect(page.getByRole("article", { name: "You" })).toContainText(
    "_Looks good!_",
  );
  await page.getByRole("button", { name: "Hide replies" }).click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.getByRole("button", { name: "2 replies" }).click();
  await expect(page.getByRole("article")).toHaveCount(3);
});

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 740 } });
  test("opens actions without hover", async ({ page }) => {
    await page.goto(story);
    const trigger = page.getByRole("button", { name: "Show comment actions" });
    await trigger.tap();
    await expect(
      page.getByRole("button", { name: "React", exact: true }),
    ).toBeFocused();
    await page.getByRole("button", { name: "Reply", exact: true }).tap();
    await expect(page.getByRole("textbox")).toBeFocused();
    await page.getByRole("button", { name: "Cancel" }).tap();
    await expect(page.getByRole("textbox")).toHaveCount(0);
  });
});
