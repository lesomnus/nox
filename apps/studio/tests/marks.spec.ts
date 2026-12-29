import { resolve } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { outsideAgent, type OutsideAgent } from "./pictures";
import { expect, test as base, type Studio } from "./studio";

const source = `import { Avatar, Box, Stack, Text } from "@lesomnus/nox";
import { Row } from "./row";
import styles from "./list.module.css";

const teamName = "Studio team";
function PlanCard({ name }: { name: string }) {
  return (
    <Stack gap={8} padding={16}>
      <Text>{name}</Text>
    </Stack>
  );
}

export default function Plans() {
  return (
    <Stack gap={16} padding={24}>
      <Text variant="title">Studio team</Text>
      <Text>First</Text>
      <Text>Second</Text>
      <Text>Third</Text>
      <h3>Plans</h3>
      <Stack direction="row" gap={12}>
        <PlanCard name="Free" />
        <PlanCard name="Team" />
      </Stack>
      <Box>
        Atlas
        <Avatar name="Mina" />
      </Box>
      <Row />
      <ul className={styles.list}>
        <li className={styles.item}>Members</li>
      </ul>
      <div style={{ height: 1800 }} />
      <Text>At the end</Text>
    </Stack>
  );
}
`;
const row = `import { Stack, Text } from "@lesomnus/nox";

export function Row() {
  return (
    <Stack gap={4}>
      <Text>In a row</Text>
    </Stack>
  );
}
`;
const css = `.list {
  display: grid;
  gap: 16px;
}
.item {
  padding: 4px;
}
.none {
  gap: 2px;
}
@media (min-width: 200px) {
  .item {
    margin: 1px;
  }
}
`;
const test = base.extend<{ outside: OutsideAgent }>({
  outside: async ({ studio, page }, use) => {
    const agent = await outsideAgent(page, {
      command: process.execPath,
      args: [resolve("apps/studio/agent/mcp.mjs")],
      env: { NOX_STUDIO_STATE_DIR: resolve(studio.file, "../state") },
    });
    await use(agent);
    await agent.close();
  },
});
test.use({ source, files: { "row.tsx": row, "list.module.css": css } });

const parts = (page: Page) => ({
  marks: page.locator(".overlay .mark-open"),
  card: (name: string | RegExp) => page.getByRole("group", { name }),
  draft: page.getByRole("region", { name: "Changes in this draft" }),
  save: page
    .getByRole("region", { name: "Ready for you to review" })
    .getByRole("button", { name: "Save", exact: true }),
});
/** Hands the draft over, and waits until the person can decide about it. */
async function finish(page: Page, outside: OutsideAgent) {
  await outside.use("studio_commit", { note: "Done" });
  await expect(parts(page).save).toBeVisible();
}
/** Every change was taken back, and somebody closes what is left of the draft. */
async function closeEmpty(studio: Studio, page: Page) {
  const { save } = parts(page);
  const review = page.getByRole("region", { name: "Ready for you to review" });
  // It says so only if the draft has the same bytes as the file, which has not changed until now.
  await expect(review).toContainText("Nothing left to save");
  await expect(save).toHaveCount(0);
  await review.getByRole("button", { name: "Discard" }).click();
  await expect(review).toHaveCount(0);
  await expect(page.locator(".holder-banner")).toHaveCount(0);
  await expect(page.getByText("Nothing left to save")).toHaveCount(0);
  await studio.saved(source);
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Saved changes" }),
  ).toBeVisible();
  await expect(page.locator(".history-entry")).toHaveCount(0);
}
/** Another file, which the person has to allow. */
async function widen(page: Page, outside: OutsideAgent, path: string) {
  const asked = outside.use("studio_request_scope", {
    reason: "It is there.",
    targets: [{ path }],
  });
  const allow = page.getByRole("button", { name: "Allow", exact: true });
  await allow.click();
  expect((await asked).answer).toBe("approved");
  // The next question has the same button.
  await expect(allow).toHaveCount(0);
}
const beside = (path: string, name: string) =>
  path.replace(/[^/]*$/, "") + name;

test("every mark opens its own change, also of several that went away", async ({
  studio,
  page,
  outside,
}) => {
  const { marks, card, draft } = parts(page);
  const path = await outside.ask("Tidy it up");
  // Two steps, because marks that are left behind come from the one before.
  await outside.edit(path, (id) => [
    { type: "remove", id: id("Text", 1) },
    { type: "remove", id: id("Text", 2) },
  ]);
  await expect(marks).toHaveCount(2);
  await outside.edit(path, (id) => [
    { type: "remove", id: id("Text", 1) },
    {
      type: "replace_range",
      range: id("Text", 0),
      code: '<Text variant="title">{teamName}</Text>',
    },
  ]);
  await finish(page, outside);
  await page.getByRole("button", { name: "Run code" }).click();
  await expect(marks).toHaveCount(4);
  // The summary has the same ones.
  await expect(draft).toContainText("4 changes");
  for (const text of ["First", "Second", "Third"])
    await expect(draft).toContainText(`Removed Text “${text}”`);
  await expect(draft).toContainText("Changed Text");
  const gone = new Set<string>();
  for (const mark of await marks.all()) {
    await mark.click();
    await expect(mark).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator('.mark-open[aria-expanded="true"]')).toHaveCount(
      1,
    );
    gone.add(await page.locator(".change-card .diff").innerText());
  }
  expect(gone.size).toBe(4);

  // The tag is the same, and the text is not.
  await page.locator('.overlay .mark-open[data-kind="changed"]').click();
  const title = card("Changed Text");
  await expect(title).toContainText("{teamName}");
  await expect(title).toContainText("Studio team");
  await expect(title).not.toContainText("The same code");
  await expect(title).toContainText("Resets the text to “Studio team”");
  await title.getByRole("button", { name: "Take back" }).click();
  await expect(marks).toHaveCount(3);
  await expect(
    studio.screen().getByText("Studio team", { exact: true }),
  ).toBeVisible();
});

test("the mark of a removed layer is at the gap where it was", async ({
  studio,
  page,
  outside,
}) => {
  const { marks, card } = parts(page);
  const text = (name: string) =>
    studio.screen().getByText(name, { exact: true });
  const path = await outside.ask("Fewer of them");
  await outside.edit(path, (id) => [
    { type: "remove", id: id("Text", 2) },
    { type: "remove", id: id("PlanCard", 1) },
    { type: "remove", id: id("Text", 4) },
  ]);
  await finish(page, outside);
  await expect(marks).toHaveCount(3);
  await expect(page.locator(".agent-gone")).toHaveCount(3);
  const box = async (at: Locator) => (await at.boundingBox())!;
  /** The line of the change with this text, between two edges. */
  const line = async (index: number) =>
    box(page.locator(".agent-gone").nth(index));
  const lines = [await line(0), await line(1), await line(2)];
  const [first, third, free, end] = await Promise.all([
    box(text("First")),
    box(text("Third")),
    box(text("Free")),
    box(studio.screen().locator("[data-nox-node]").first()),
  ]);
  const flat = lines.filter((l) => l.width > l.height);
  flat.sort((a, b) => a.y - b.y);
  expect(flat).toHaveLength(2);
  expect(flat[0].y).toBeGreaterThanOrEqual(first.y + first.height);
  expect(flat[0].y).toBeLessThanOrEqual(third.y);
  // It was the last one.
  expect(flat[1].y).toBeGreaterThan(end.y + end.height / 2);
  // The plans are in a row.
  const upright = lines.find((l) => l.height > l.width)!;
  expect(upright.x).toBeGreaterThanOrEqual(free.x + free.width);
  await page
    .getByRole("button", { name: /^Removed Text/ })
    .first()
    .click();
  await expect(card(/^Removed Text/)).toBeVisible();
});

test("a long line of code stays in the card", async ({ page, outside }) => {
  const { marks } = parts(page);
  const path = await outside.ask("Say more about it");
  const add = Array.from({ length: 12 }, (_, i) => `a-long-name-${i}`);
  await outside.edit(path, (id) => [{ type: "class", id: id("Text", 1), add }]);
  await finish(page, outside);
  await marks.click();
  const diff = page.locator(".change-card .diff");
  await expect(diff).toContainText("a-long-name-11");
  const over = await diff.evaluate((node) => {
    const card = node.closest(".change-card")!.getBoundingClientRect();
    return [...node.querySelectorAll("*")].filter(
      (n) => n.getBoundingClientRect().right > card.right,
    ).length;
  });
  expect(over).toBe(0);
});

test("a layer that moves past a text has a mark, and goes back", async ({
  studio,
  page,
  outside,
}) => {
  const { marks, card } = parts(page);
  const path = await outside.ask("The avatar goes before the name");
  await outside.edit(path, (id) => [
    { type: "reparent", id: id("Avatar"), parent: id("Box"), index: 0 },
  ]);
  await finish(page, outside);
  await expect(marks).toHaveCount(1);
  const row = page.getByRole("treeitem").filter({ hasText: /^Avatar/ });
  await expect(row.locator(".layer-mark, [data-mark]")).toHaveCount(1);
  await marks.click();
  const change = card("Moved Avatar");
  await change.getByRole("button", { name: "Take back" }).click();
  await expect(marks).toHaveCount(0);
  // It is behind the text again.
  await closeEmpty(studio, page);
});

test("another tag has one mark, and goes back with its import", async ({
  studio,
  page,
  outside,
}) => {
  const { marks, card } = parts(page);
  const path = await outside.ask("Use other elements");
  await outside.edit(path, (id) => [
    { type: "retag", id: id("h3"), name: "h4" },
    { type: "retag", id: id("Stack", 1), name: "Box" },
  ]);
  await finish(page, outside);
  await expect(marks).toHaveCount(2);
  for (const [now, before] of [
    ["h4", "h3"],
    ["Box", "Stack"],
  ]) {
    await page.getByRole("button", { name: `Changed to ${now}, line` }).click();
    const change = card(`Changed to ${now}`);
    await expect(change).toContainText(`Changes it back to ${before}`);
    await change.getByRole("button", { name: "Take back" }).click();
    await expect(change).toHaveCount(0);
  }
  await expect(marks).toHaveCount(0);
  await closeEmpty(studio, page);
});

test("a change inside of a component has a mark that leads there", async ({
  studio,
  page,
  outside,
}) => {
  const { marks, card } = parts(page);
  const path = await outside.ask("More room in the plans");
  await outside.edit(
    path,
    (id) => [{ type: "set", id: id("Stack"), name: "gap", value: 20 }],
    "PlanCard",
  );
  await finish(page, outside);
  // Both plans look different by the same change.
  await expect(marks).toHaveCount(1);
  await expect(page.locator(".agent-mark")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Changed inside PlanCard: Changed Stack" })
    .click();
  await expect(
    page.getByRole("button", { name: "Close component" }),
  ).toBeVisible();
  await expect(card("Changed Stack")).toContainText("gap={20}");
  await expect(studio.layers().first()).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("changes in other files have marks where they show", async ({
  studio,
  page,
  outside,
}) => {
  const { marks, card, draft } = parts(page);
  const list = studio.screen().getByRole("list");
  const path = await outside.ask("More room in the list");
  const sheet = beside(path, "list.module.css");
  await widen(page, outside, sheet);
  await widen(page, outside, beside(path, "row.tsx"));
  await outside.edit(sheet, () => [
    { type: "set", id: "r0", name: "gap", value: 24 },
    { type: "set", id: "r2", name: "gap", value: 6 },
  ]);
  await outside.edit(beside(path, "row.tsx"), (id) => [
    { type: "set", id: id("Stack"), name: "gap", value: 10 },
  ]);
  await finish(page, outside);
  await expect(draft).toContainText(".list gap 16px → 24px");
  await expect(draft).toContainText(".none gap 2px → 6px");
  // Nothing on the screen has the other class.
  await expect(marks).toHaveCount(2);
  await page.getByRole("button", { name: /^Changed \.list: / }).click();
  const rule = card("Changed .list");
  await expect(rule).toContainText("gap 16px → 24px");
  // The rest of the draft stays.
  await rule.getByRole("button", { name: "Take back" }).click();
  await expect(rule).toHaveCount(0);
  await expect(draft).not.toContainText(".list gap");
  await expect(draft).toContainText(".none gap 2px → 6px");
  await expect(marks).toHaveCount(1);
  await expect(list).toHaveCSS("row-gap", "16px");
  // It is one step by hand.
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+z");
  await expect(draft).toContainText(".list gap 16px → 24px");
  await expect(list).toHaveCSS("row-gap", "24px");
  await page.getByRole("button", { name: /^Changed inside Row: / }).click();
  await expect(card("Changed Stack")).toContainText("gap={10}");
  await expect(studio.screen().getByText("In a row")).toBeVisible();
});

test("a rule in a media query is taken back on its own", async ({
  studio,
  page,
  outside,
}) => {
  const { card, draft } = parts(page);
  const item = studio.screen().getByRole("listitem");
  const path = await outside.ask("More room around the items");
  const sheet = beside(path, "list.module.css");
  await widen(page, outside, sheet);
  await outside.edit(sheet, () => [
    { type: "set", id: "r1", name: "padding", value: 7 },
    { type: "set", id: "r4", name: "margin", value: 9 },
  ]);
  await finish(page, outside);
  await expect(item).toHaveCSS("margin-top", "9px");
  const said = ".item at @media (min-width: 200px) margin 1px → 9px";
  await expect(draft).toContainText(said);
  await page.getByRole("button", { name: /^Changed \.item at @media/ }).click();
  await card("Changed .item at @media (min-width: 200px)")
    .getByRole("button", { name: "Take back" })
    .click();
  await expect(draft).not.toContainText(said);
  // The rule for every width stays as the draft has it.
  await expect(draft).toContainText(".item padding 4px → 7px");
  await expect(item).toHaveCSS("margin-top", "1px");
  await expect(item).toHaveCSS("padding-top", "7px");
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+z");
  await expect(draft).toContainText(said);
  await expect(item).toHaveCSS("margin-top", "9px");
});

test("a draft that nothing on the canvas shows is told in words", async ({
  page,
  outside,
}) => {
  const { marks, draft, save } = parts(page);
  const path = await outside.ask("Prepare the other list");
  const sheet = beside(path, "list.module.css");
  await widen(page, outside, sheet);
  await outside.edit(sheet, () => [
    { type: "set", id: "r2", name: "gap", value: 6 },
  ]);
  await finish(page, outside);
  await expect(draft).toContainText(".none gap 2px → 6px");
  await expect(marks).toHaveCount(0);
  await save.click();
  await expect(save).toHaveCount(0);
});

test("the one layer that a request changed comes into view", async ({
  studio,
  page,
  outside,
}) => {
  const last = studio.screen().getByText("At the end");
  await studio.selectLayer(0);
  await page.keyboard.press("Escape");
  const inView = () =>
    page.evaluate(() => {
      const mark = document
        .querySelector(".agent-mark")
        ?.getBoundingClientRect();
      const view = document.querySelector(".viewport")!.getBoundingClientRect();
      return !!mark && mark.top >= view.top && mark.bottom <= view.bottom;
    });
  const path = await outside.ask("Say it louder");
  await outside.edit(path, (id) => [
    { type: "set", id: id("Text", 4), name: "variant", value: "title" },
  ]);
  await expect(page.locator(".agent-mark")).toHaveCount(1);
  expect(await inView()).toBe(false);
  await finish(page, outside);
  await expect.poll(inView).toBe(true);
  await expect(last).toBeVisible();
});
