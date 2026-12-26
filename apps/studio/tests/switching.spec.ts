import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Page } from "@playwright/test";
import { board } from "./board";
import { expect, test, type Studio } from "./studio";

// A screen that throws, and a file that cannot be opened.
test.use({ source: board(), logs: /Error: not today|400 .*__nox\/screens/ });

const second = `import { Stack, Text } from "@lesomnus/nox";
import "./second.css";

export default function Second() {
  return (
    <Stack gap={8} padding={12}>
      <Text>Other screen</Text>
    </Stack>
  );
}
`;
/** Puts a file next to the screen of the test. */
function beside(studio: Studio, name: string, text: string) {
  const path = resolve(dirname(studio.file), name);
  writeFileSync(path, text);
  return path;
}
const mark = (page: Page) =>
  page.evaluate(() => void Object.assign(window, { sameStudio: true }));
const isSame = (page: Page) => page.evaluate(() => "sameStudio" in window);
const pathOf = (path: string) => path.slice(resolve(".").length + 1);
/** Asks as another program or window would. */
const post = (page: Page, path: string) =>
  page.evaluate(
    async (path) =>
      (
        await fetch("/__nox/screens", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path }),
        })
      ).ok,
    pathOf(path),
  );
async function open(page: Page, path: string) {
  await page.keyboard.press("Control+o");
  const find = page.getByRole("combobox", { name: "Find a file" });
  await find.fill(pathOf(path));
  await find.press("Enter");
  await expect(find).toHaveCount(0);
}
const pages = (page: Page) => page.getByRole("list", { name: "Open screens" });
const go = (page: Page, name: string) =>
  pages(page).getByRole("button", { name, exact: true }).click();

test("Studio stays while another screen opens, and each keeps its edits", async ({
  studio,
  page,
}) => {
  beside(studio, "second.css", "body { letter-spacing: 3px }");
  const other = beside(studio, "second.tsx", second);
  await mark(page);
  await studio.selectLayer(1);
  await studio.field("gap").fill("12");
  // It is still being typed, and belongs to the first screen.
  await open(page, other);
  const { screen } = studio;
  await expect(screen().getByText("Other screen")).toBeVisible();
  await expect(screen().getByText("Alpha")).toHaveCount(0);
  await expect(studio.layers()).toHaveCount(2);
  await expect(screen().locator("body")).toHaveCSS("letter-spacing", "3px");
  await expect.poll(studio.read).toBe(board().replace("{8}", "{12}"));
  expect(readFileSync(other, "utf8")).toBe(second);

  await studio.selectLayer(0);
  await studio.field("gap").fill("30");
  await studio.field("gap").press("Enter");
  await expect.poll(() => readFileSync(other, "utf8")).toContain("gap={30}");
  await expect(studio.node(0)).toHaveCSS("row-gap", "30px");

  // Back, without the styles of the other one.
  await go(page, "profile");
  await expect(screen().getByText("Alpha")).toBeVisible();
  await expect(studio.node(1)).toHaveCSS("row-gap", "12px");
  await expect(screen().locator("body")).toHaveCSS("letter-spacing", "normal");
  await expect(pages(page).getByRole("listitem")).toHaveCount(2);
  await studio.selectLayer(1);
  await studio.field("gap").fill("14");
  await studio.field("gap").press("Enter");
  await studio.saved(board().replace("{8}", "{14}"));
  await expect(studio.node(1)).toHaveCSS("row-gap", "14px");

  // The history says where the entry of the other file belongs.
  await studio.button("History").click();
  const entries = page.locator(".history-entry");
  await expect(entries.first()).toContainText("Set gap on Stack");
  await expect(entries.first().locator(".history-place")).toHaveCount(0);
  await expect(entries.nth(1).locator(".history-place")).toHaveText(
    "second.tsx",
  );
  expect(await isSame(page)).toBe(true);
});

test("a copy with the same text is a screen of its own", async ({
  studio,
  page,
}) => {
  const copy = beside(studio, "copy.tsx", board());
  await open(page, copy);
  await expect(page.locator(".save-state")).toHaveText("Saved to copy.tsx");
  await studio.selectLayer(1);
  await studio.field("gap").fill("33");
  await studio.field("gap").press("Enter");
  await expect
    .poll(() => readFileSync(copy, "utf8"))
    .toBe(board().replace("{8}", "{33}"));
  await expect(studio.node(1)).toHaveCSS("row-gap", "33px");
  expect(studio.read()).toBe(board());
  await go(page, "profile");
  await expect(studio.node(1)).toHaveCSS("row-gap", "8px");
});

test("a screen that throws does not take the next one with it", async ({
  studio,
  page,
}) => {
  const bad = beside(
    studio,
    "bad.tsx",
    second
      .replace('import "./second.css";\n', "")
      .replace(
        "  return (",
        '  if (1) throw new Error("not today");\n  return (',
      ),
  );
  await mark(page);
  await open(page, bad);
  await expect(page.locator(".save-state")).toContainText("bad.tsx");
  await expect(page.getByText("not today").first()).toBeVisible();
  await go(page, "profile");
  await expect(studio.screen().getByText("Alpha")).toBeVisible();
  await expect(page.getByText("not today")).toHaveCount(0);
  await studio.selectLayer(1);
  expect(await isSame(page)).toBe(true);
});

test("every window follows, also in Preview, and says who opened it", async ({
  studio,
  page,
  context,
}) => {
  const other = beside(
    studio,
    "second.tsx",
    second.replace(/import "\..*\n/, ""),
  );
  const window2 = await context.newPage();
  await window2.goto(studio.url);
  await expect(window2.getByRole("treeitem")).toHaveCount(7);
  await window2.keyboard.press("Control+e");
  await mark(window2);
  expect(await post(page, other)).toBe(true);
  for (const p of [page, window2]) {
    await expect(p.getByRole("combobox", { name: "Screen" })).toContainText(
      "second",
    );
    await expect(
      p
        .frameLocator('.art[data-active="true"] iframe')
        .getByText("Other screen"),
    ).toBeVisible();
  }
  await expect(window2.getByText("Another window opened")).toBeVisible();
  expect(await isSame(window2)).toBe(true);
  // Fast changes end with the last one, in both.
  await Promise.all([post(page, studio.file), post(window2, other)]);
  expect(await post(page, studio.file)).toBe(true);
  for (const p of [page, window2])
    await expect(
      p.frameLocator('.art[data-active="true"] iframe').getByText("Alpha"),
    ).toBeVisible();
  await window2.close();
});

test("the open screens are a list that can be shortened", async ({
  studio,
  page,
}) => {
  const other = beside(
    studio,
    "second.tsx",
    second.replace(/import "\..*\n/, ""),
  );
  await open(page, other);
  const items = pages(page).getByRole("listitem");
  await expect(items).toHaveText(["profile", "second"]);
  await expect(
    pages(page).getByRole("button", { name: "second", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  // The order stays when the first one is open again.
  await go(page, "profile");
  await expect(page.locator(".save-state")).toContainText("profile.tsx");
  await expect(items).toHaveText(["profile", "second"]);
  await page.reload();
  await expect(items).toHaveText(["profile", "second"]);
  await studio.loaded();

  // Somebody deleted it.
  rmSync(other);
  await go(page, "second");
  await expect(page.getByRole("alert")).toContainText("does not exist");
  await items.nth(1).hover();
  await studio.button("Take second off the list").click();
  await expect(items).toHaveText(["profile"]);
});

test("what a frame still tells of the screen before is not looked for", async ({
  studio,
  page,
}) => {
  const other = beside(
    studio,
    "second.tsx",
    second.replace(/import "\..*\n/, ""),
  );
  // What the frame measures arrives late, as in a busy window.
  await page.addInitScript(() => {
    addEventListener("message", (e: MessageEvent) => {
      if (e.data?.nox?.type !== "snapshot" || !e.isTrusted) return;
      e.stopImmediatePropagation();
      const { data, origin, source } = e;
      setTimeout(
        () =>
          dispatchEvent(new MessageEvent("message", { data, origin, source })),
        700,
      );
    });
  });
  await page.reload();
  await studio.loaded();
  const asked: string[] = [];
  page.on("response", (r) => {
    if (r.url().includes("/__nox/screen/version?")) asked.push(r.url());
  });
  await studio.selectLayer(1);
  await studio.field("gap").fill("20");
  await studio.field("gap").press("Enter");
  await expect.poll(studio.read).toContain("gap={20}");
  expect(await post(page, other)).toBe(true);
  await expect(studio.layers()).toHaveCount(2);
  await studio.loaded();
  await studio.selectLayer(0);
  await expect(studio.selection()).toBeVisible();
  await studio.field("gap").fill("30");
  await studio.field("gap").press("Enter");
  await expect.poll(() => readFileSync(other, "utf8")).toContain("gap={30}");
  await expect(studio.node(0)).toHaveCSS("row-gap", "30px");
  expect(asked).toEqual([]);

  // A window that asks for such a version anyway hears that there is none, and it is no error.
  const answer = await page.request.get(
    `${studio.url}__nox/screen/version?revision=gone`,
  );
  expect([answer.status(), await answer.json()]).toEqual([200, null]);
});

test.describe("a screen that exports more than components", () => {
  test.use({
    source: board() + "export const people = ['Ada'];\n",
    // Fast Refresh says so, and the frame shows the change nevertheless.
    logs: /Could not Fast Refresh/,
  });
  test("is edited without loading Studio again", async ({ studio, page }) => {
    await mark(page);
    await studio.selectLayer(1);
    await studio.field("gap").fill("12");
    await studio.field("gap").press("Enter");
    await expect(studio.node(1)).toHaveCSS("row-gap", "12px");
    await studio.field("gap").fill("14");
    await studio.field("gap").press("Enter");
    await expect(studio.node(1)).toHaveCSS("row-gap", "14px");
    await page.waitForTimeout(1000);
    expect(await isSame(page)).toBe(true);
    expect(studio.read()).toContain("gap={14}");
  });
});
