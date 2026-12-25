import type { Page } from "@playwright/test";
import { expect, test } from "./studio";

test.use({ agent: "scripted" });

const people = (page: Page) => page.getByRole("list", { name: "Who is here" });
const wider = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

/** Opens sessions of agents with long names, like chats that are at work. */
const agents = (page: Page, count: number) =>
  page.evaluate(async (count) => {
    const path = location.origin + "/src/client/index.ts";
    const { StudioClient } = await import(/* @vite-ignore */ path);
    for (let i = 0; i < count; i++) {
      const client = new StudioClient({
        url: "/__nox/server",
        kind: "ai",
        label: `Agent ${i}: make the first section much more compact`,
      });
      await client.connect();
    }
  }, count);

test("finished chats leave the status bar and the layout stays as wide as the window", async ({
  studio,
  page,
}) => {
  await expect(studio.layers().first()).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.keyboard.press("Control+j");
  const input = page.getByRole("textbox", { name: "Request" });
  const log = page.getByRole("log", { name: "Conversation" });
  for (let i = 0; i < 6; i++) {
    if (i) await page.getByRole("button", { name: "New chat" }).click();
    await input.fill(`What can you do for me today, number ${i}?`);
    await input.press("Enter");
    await expect(log).toContainText("I am a script");
    await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
    expect(await wider(page)).toBeLessThanOrEqual(0);
  }
  await expect(people(page)).toHaveCount(0);
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ width, height: 720 });
    expect(await wider(page)).toBeLessThanOrEqual(0);
  }

  // A draft that waits keeps its agent here until somebody answers.
  await page.getByRole("button", { name: "New chat" }).click();
  await input.fill("Make the gap larger");
  await input.press("Enter");
  await expect(people(page)).toContainText("Scripted agent: Make the gap");
  await page
    .getByRole("region", { name: "Ready for you to review" })
    .getByRole("button", { name: "Discard" })
    .click();
  await expect(people(page)).toHaveCount(0);
  // The conversation goes on with a new session.
  await input.fill("What can you do?");
  await input.press("Enter");
  await expect(log.getByText("I am a script")).toBeVisible();
  await expect(people(page)).toHaveCount(0);
});

test("many people collapse into a number", async ({ studio, page }) => {
  await expect(studio.layers().first()).toBeVisible();
  await agents(page, 6);
  await expect(people(page).getByRole("listitem")).toHaveCount(3);
  const more = page.getByRole("img", { name: "4 more people or agents" });
  await more.hover();
  const rest = page.getByRole("list", { name: "Others who are here" });
  await expect(rest.getByRole("listitem")).toHaveCount(4);
  await expect(rest).toContainText("Agent 5: make the first section");
  for (const width of [800, 1024, 1440]) {
    await page.setViewportSize({ width, height: 720 });
    expect(await wider(page)).toBeLessThanOrEqual(0);
    const state = page.locator(".save-state");
    const box = (await state.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.width).toBeGreaterThan(60);
  }
});
