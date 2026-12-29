import { expect, test } from "@playwright/test";

const story = (name: string) =>
  `/iframe.html?id=components-controlfield--${name}&viewMode=story`;

test("the whole row of a switch changes it once", async ({ page }) => {
  await page.goto(story("switches"));
  const mentions = page.getByRole("switch", { name: "Mentions and replies" });
  await expect(mentions).toHaveAccessibleDescription(/When somebody mentions/);
  await expect(mentions).toBeChecked();
  await page.getByText("When somebody mentions you").click();
  await expect(mentions).not.toBeChecked();
  await mentions.click();
  await expect(mentions).toBeChecked();
  await page.keyboard.press("Space");
  await expect(mentions).not.toBeChecked();
  // Between the text and the switch.
  const row = page.locator("label").filter({ hasText: "Weekly summary" });
  const box = (await row.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2 + 40, box.y + box.height / 2);
  await expect(
    page.getByRole("switch", { name: "Weekly summary" }),
  ).toBeChecked();
  await page.getByText("Security alerts").click({ force: true });
  const security = page.getByRole("switch", { name: "Security alerts" });
  await expect(security).toBeDisabled();
  await expect(security).toBeChecked();
});

test("the text of a row starts where the label of a field does", async ({
  page,
}) => {
  await page.goto(story("switches"));
  const x = async (text: string) =>
    (await page.getByText(text, { exact: true }).boundingBox())!.x;
  expect(await x("Weekly summary")).toBeCloseTo(await x("Email"), 0);
});

test("a checkbox belongs to its form", async ({ page }) => {
  await page.goto(story("checkboxes"));
  const terms = page.getByRole("checkbox", { name: /^I have read/ });
  const send = page.getByRole("button", { name: "Send" });
  await send.click();
  // It is required, so nothing was sent.
  await expect(page.getByRole("status")).toHaveText("");
  await page.getByRole("link", { name: "terms of service" }).click();
  await expect(terms).not.toBeChecked();
  await page.getByText("I have read").click({ position: { x: 5, y: 5 } });
  await expect(terms).toBeChecked();
  await send.click();
  await expect(page.getByRole("status")).toHaveText("terms=yes&topic=design");
  await expect(
    page.getByRole("checkbox", { name: "Everything" }),
  ).toHaveJSProperty("indeterminate", true);
});
