import { expect, test } from "@playwright/test";

const story = (name: string, width = 640) =>
  `/iframe.html?id=components-mediacard--${name}&viewMode=story&args=width:${width}`;

test("the whole card is a link, and the buttons on it are not", async ({
  page,
}) => {
  await page.goto(story("pressable"));
  const status = page.getByRole("status");
  const card = page.getByRole("article").first();
  const box = (await card.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.2, box.y + 60);
  await expect(status).toHaveText("link");
  await card.getByRole("button", { name: "Play" }).click();
  await expect(status).toHaveText("play");
  await card.getByRole("button", { name: "Share" }).click();
  await expect(status).toHaveText("share");
  const link = card.getByRole("link");
  await expect(link).toHaveAccessibleName(/^The winter storms/);
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(status).toHaveText("link");

  await page.getByRole("button", { name: "Harbor" }).click();
  await expect(status).toHaveText("button");
  await expect(
    page.getByRole("button", { name: "Not in your plan" }),
  ).toBeDisabled();
});

test("the media keeps its shape without a picture and after a failure", async ({
  page,
}) => {
  await page.route("**/never-answers.png", () => {});
  await page.goto(story("media"));
  await expect(
    page.getByRole("img", {
      name: "The lighthouse in the evening. The image could not be loaded.",
    }),
  ).toBeVisible();
  const heights = await page.getByRole("article").evaluateAll((cards) =>
    cards.map((card) => {
      const { width, height } = card.firstElementChild!.getBoundingClientRect();
      return width / height;
    }),
  );
  expect(heights).toHaveLength(4);
  for (const ratio of heights.slice(0, 3)) expect(ratio).toBeCloseTo(16 / 9, 1);
  expect(heights[3]).toBeCloseTo(1, 1);
});

test("badges are at the same side as the start of the text", async ({
  page,
}) => {
  await page.goto(story("pressable"));
  const card = page.getByRole("article").first();
  const x = async (text: string) =>
    (await card.getByText(text, { exact: true }).boundingBox())!.x;
  expect(await x("In review")).toBeLessThan(await x("4K"));
  await page.evaluate(() => (document.documentElement.dir = "rtl"));
  expect(await x("In review")).toBeGreaterThan(await x("4K"));
});
