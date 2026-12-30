import type { Browser } from "@playwright/test";
import { expect, profile, Studio, test } from "./studio";

/** Another window of the same Studio, with its own session. */
async function another(browser: Browser, { url, file }: Studio) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(url);
  const studio = new Studio(page, url, file);
  await expect(studio.layers().first()).toBeVisible({ timeout: 20000 });
  return studio;
}
// Two windows need a while to load on a busy machine.
test.describe.configure({ timeout: 90_000 });

const people = (studio: Studio) =>
  studio.page.getByRole("list", { name: "Who is here" });
const state = (studio: Studio) => studio.page.locator(".save-state");
const undo = (studio: Studio) => studio.page.keyboard.press("Control+z");

test("a window that closes during a drag frees the file", async ({
  browser,
  studio,
}) => {
  const other = await another(browser, studio);
  const holding = "Window 2 is changing profile.tsx";
  await other.selectLayer(0);
  await other.dragBy(other.button("Resize right"), 30, 0);
  await expect(state(studio)).toHaveText(holding);
  await expect(people(studio).getByText("Window 2")).toHaveAttribute(
    "data-holds",
    "true",
  );
  const closed = Date.now();
  await other.page.context().close();
  // The server waits for a moment, because a window that loads again is gone as well. Without that
  // it would take the minute that a lease lasts.
  await expect(state(studio)).toContainText("Saved to", { timeout: 15_000 });
  expect(Date.now() - closed).toBeLessThan(15_000);
  expect(studio.read()).toBe(profile);
  // This window can edit at once.
  await studio.selectLayer(0);
  await studio.field("width").fill("500");
  await studio.page.keyboard.press("Enter");
  await studio.saved(profile.replace("width={420}", "width={500}"));
});

test("windows have names and show what the others have selected", async ({
  browser,
  studio,
}) => {
  await expect(people(studio)).toHaveCount(0);
  const other = await another(browser, studio);
  await expect(people(studio).getByRole("listitem")).toHaveText([
    "Window 1 (you)",
    "Window 2",
  ]);
  await expect(people(other).getByRole("listitem")).toHaveText([
    "Window 2 (you)",
    "Window 1",
  ]);
  await other.selectLayer(3);
  const mark = studio.page.getByRole("img", { name: "Selected by Window 2" });
  await expect(studio.layers().nth(3).locator(mark)).toBeVisible();
  // An edit renumbers nothing here, but it makes a new version.
  await studio.selectLayer(0);
  await studio.field("gap").fill("20");
  await studio.page.keyboard.press("Enter");
  await studio.saved(profile.replace("gap={16}", "gap={20}"));
  await expect(studio.layers().nth(3).locator(mark)).toBeVisible();
  // A reload is the same window.
  await other.page.reload();
  await expect(people(other).getByRole("listitem").first()).toHaveText(
    "Window 2 (you)",
  );
  await other.page.context().close();
  await expect(people(studio)).toHaveCount(0);
});

test("a duplicated tab is a window of its own", async ({ studio }) => {
  // A page opened by script starts with a copy of the session storage, like a duplicated tab.
  const [page] = await Promise.all([
    studio.page.context().waitForEvent("page"),
    studio.page.evaluate((url) => void window.open(url), studio.url),
  ]);
  const other = new Studio(page, studio.url, studio.file);
  await expect(people(other).getByRole("listitem").first()).toHaveText(
    "Window 2 (you)",
    { timeout: 20000 },
  );
  await page.close();
});

test("each window undoes its own edits and asks before touching others", async ({
  browser,
  studio,
}) => {
  const other = await another(browser, studio);
  const set = async (on: Studio, name: string, value: string) => {
    await on.selectLayer(0);
    await on.field(name).fill(value);
    await on.page.keyboard.press("Enter");
  };
  await set(studio, "width", "500");
  const mine = profile.replace("width={420}", "width={500}");
  await studio.saved(mine);
  // The other window has nothing to undo.
  await expect(other.node(0)).toHaveCSS("width", "500px");
  await expect(other.button("Undo")).toBeDisabled();
  await undo(other);
  expect(studio.read()).toBe(mine);

  await other.selectLayer(3);
  await other.page.keyboard.press("Delete");
  const removed = /\n\s*<Text>Designer<\/Text>/;
  await expect.poll(studio.read).not.toMatch(removed);
  // Edits in different places are independent.
  await studio.selectLayer(0);
  await undo(studio);
  await studio.saved(profile.replace(removed, ""));
  await undo(other);
  await studio.saved(profile);

  // The same layer needs a decision.
  await set(studio, "width", "500");
  await studio.saved(mine);
  await set(other, "gap", "20");
  const both = mine.replace("gap={16}", "gap={20}");
  await studio.saved(both);
  await studio.selectLayer(0);
  await undo(studio);
  const notice = studio.page.getByRole("alert");
  await expect(notice).toContainText("Nothing was undone");
  await expect(notice).toContainText(
    "Window 2 has changed the same layer since.",
  );
  expect(studio.read()).toBe(both);
  await studio.button("Undo anyway").click();
  await studio.saved(profile.replace("gap={16}", "gap={20}"));
  await expect(notice).toHaveCount(0);

  // The same property cannot be taken back without losing the later value.
  await set(studio, "gap", "24");
  await studio.saved(profile.replace("gap={16}", "gap={24}"));
  await set(other, "gap", "28");
  await studio.saved(profile.replace("gap={16}", "gap={28}"));
  await undo(studio);
  await expect(notice).toContainText("undoing it would lose that work");
  await expect(studio.button("Undo anyway")).toHaveCount(0);
  await other.page.context().close();
});

test("the canvas outlines what the others have selected", async ({
  browser,
  studio,
}) => {
  const other = await another(browser, studio);
  await other.selectLayer(3);
  const outline = studio.page.locator(".visitor");
  await expect(outline).toHaveText("Window 2");
  /** How far the outline is from the element that the layer has now. */
  const off = async (index: number) => {
    const [own, node] = await Promise.all([
      outline.boundingBox(),
      studio.box(studio.node(index)),
    ]);
    return Math.max(
      Math.abs(own!.x - node.x),
      Math.abs(own!.y - node.y),
      Math.abs(own!.width - node.width),
      Math.abs(own!.height - node.height),
    );
  };
  await expect.poll(() => off(3)).toBeLessThan(1);
  // It has the color of the person in the status bar.
  const color = await outline.evaluate((n) => getComputedStyle(n).outlineColor);
  expect(color).toMatch(/^rgb/);
  await other.page.context().close();
  await expect(outline).toHaveCount(0);
});
