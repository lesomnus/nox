import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test, type Studio } from "./studio";

const screen = (name: string, text: string) =>
  `import { Stack, Text } from "@lesomnus/nox";

export default function ${name}() {
  return (
    <Stack gap={16} padding={24} width={400}>
      <Stack direction="row" gap={12}>
        <Text>${text}</Text>
      </Stack>
      <Text>One line too many</Text>
    </Stack>
  );
}
`;
const source = screen("ProfileCard", "Lin Park");
const second = screen("Second", "Other screen");
test.use({
  source,
  agent: "scripted",
  files: { "second.tsx": second },
});

const parts = (page: Page) => {
  const box = page.getByRole("region", { name: "Ask the assistant" });
  return {
    box,
    field: page.getByRole("textbox", { name: "Ask about the selection" }),
    in: (name: string) => box.getByRole("button", { name, exact: true }),
    away: box.getByRole("group", { name: "On another screen" }),
    dock: page.getByRole("region", { name: "Ready for you to review" }),
  };
};
const fileOf = (studio: Studio, name: string) =>
  resolve(dirname(studio.file), name);
async function open(page: Page, studio: Studio, name: string, text: string) {
  await page.keyboard.press("Control+o");
  const find = page.getByRole("combobox", { name: "Find a file" });
  await find.fill(fileOf(studio, name).slice(resolve(".").length + 1));
  await find.press("Enter");
  await expect(studio.screen().getByText(text)).toBeVisible();
}
async function ask(page: Page, text: string) {
  const { field } = parts(page);
  await field.fill(text);
  await field.press("Enter");
}

test("a draft stays with its screen, and another screen gets a request of its own", async ({
  studio,
  page,
}) => {
  const { box, in: button, away, dock } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+k");
  await ask(page, "Polish this card");
  await expect(button("Save")).toBeVisible({ timeout: 20_000 });

  await open(page, studio, "second.tsx", "Other screen");
  await studio.selectLayer(2);
  await expect(away).toContainText("Draft in profile.tsx");
  await expect(box).not.toContainText("This is calmer now");
  await expect(box.getByText("Click a mark")).toHaveCount(0);
  await expect(page.locator(".mark-open")).toHaveCount(0);
  await page.keyboard.press("Control+j");
  await expect(dock).toContainText("Draft in profile.tsx");
  await expect(
    dock.getByRole("button", { name: "Go to profile" }),
  ).toBeVisible();

  // It is about what is on the screen now.
  await ask(page, "Make the gap larger");
  await expect(box).toContainText("The gap is 24px now", { timeout: 20_000 });
  await expect(away).toHaveCount(0);
  await expect(studio.node(0)).toHaveCSS("row-gap", "24px");
  await expect(dock).toHaveCount(2);
  await button("Save").click();
  await expect
    .poll(() => readFileSync(fileOf(studio, "second.tsx"), "utf8"))
    .toBe(second.replace("{16}", "{24}"));
  expect(studio.read()).toBe(source);

  // The first draft waits where it belongs, together with its conversation.
  await dock.getByRole("button", { name: "Go to profile" }).click();
  await expect(studio.screen().getByText("Lin Park")).toBeVisible();
  await expect(page.locator(".mark-open").first()).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(box).toContainText("This is calmer now");
  await ask(page, "Make the gap larger");
  await expect(box).toContainText("The gap is 28px now", { timeout: 20_000 });
  await button("Save").click();
  await expect.poll(studio.read).toContain("gap={28}");
});

test("the draft of another chat does not hide the newest answer", async ({
  studio,
  page,
}) => {
  const { in: button } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+k");
  await ask(page, "Polish this card");
  await expect(button("Save")).toBeVisible({ timeout: 20_000 });
  await open(page, studio, "second.tsx", "Other screen");
  await studio.selectLayer(2);
  await page.keyboard.press("Control+j");
  await ask(page, "Make the gap larger");
  const chat = page.getByRole("log", { name: "Conversation" });
  const answer = chat.getByText("The gap is 24px now");
  await expect(answer).toBeVisible({ timeout: 20_000 });
  // The other one is there as well, in front of the conversation.
  const other = chat.getByRole("article").filter({ hasText: "· Polish this" });
  await expect(other).toHaveCount(1);
  const top = async (it: typeof chat) => (await it.boundingBox())!.y;
  expect(await top(other)).toBeLessThan(await top(answer));
  await expect(answer).toBeInViewport({ ratio: 1 });
});

test.describe("a small window", () => {
  test.use({ viewport: { width: 1024, height: 640 } });
  test("shows the newest answer next to two drafts", async ({
    studio,
    page,
  }) => {
    const { in: button, dock } = parts(page);
    await studio.selectLayer(0);
    await page.keyboard.press("Control+k");
    await ask(page, "Polish this card");
    await expect(button("Save")).toBeVisible({ timeout: 20_000 });
    await open(page, studio, "second.tsx", "Other screen");
    await studio.selectLayer(2);
    await page.keyboard.press("Control+j");
    await ask(page, "Make the gap larger");
    const chat = page.getByRole("log", { name: "Conversation" });
    const answer = chat.getByText("The gap is 24px now");
    await expect(answer).toBeVisible({ timeout: 20_000 });
    await expect(dock).toHaveCount(2);
    await expect(answer).toBeInViewport({ ratio: 1 });

    // The draft of the other chat takes a line in both places, and opens in them.
    const line = dock.filter({ hasText: "Draft in profile.tsx" });
    expect((await line.boundingBox())!.height).toBeLessThan(48);
    const other = chat
      .getByRole("article")
      .filter({ hasText: "· Polish this" });
    await expect(other).toHaveCount(1);
    expect((await other.boundingBox())!.height).toBeLessThan(48);
    await line.getByRole("button", { name: "Show what to decide" }).click();
    await expect(line.getByRole("button", { name: "Save" })).toBeVisible();
    await other.locator("summary").click();
    await expect(
      other.getByRole("region", { name: "Changes in this draft" }),
    ).toBeVisible();
  });
});

test("a draft can be accepted from another screen, with its file named", async ({
  studio,
  page,
}) => {
  const { in: button, away } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+k");
  await ask(page, "Polish this card");
  await expect(button("Save")).toBeVisible({ timeout: 20_000 });
  await open(page, studio, "second.tsx", "Other screen");
  const accept = away.getByRole("button", { name: "Save" });
  await expect(accept).toHaveAttribute(
    "title",
    "Save this draft to profile.tsx",
  );
  await accept.click();
  await expect.poll(studio.read).toContain("gap={20}");
  await expect(away).toHaveCount(0);
  expect(readFileSync(fileOf(studio, "second.tsx"), "utf8")).toBe(second);
});

test.describe("while the agent works", () => {
  test.beforeEach(() => {
    process.env.NOX_STUDIO_SCRIPTED_PACE = "2500";
  });
  test.afterEach(() => {
    delete process.env.NOX_STUDIO_SCRIPTED_PACE;
  });
  test("a request that waits stays with the screen it was written on", async ({
    studio,
    page,
  }) => {
    const { box, in: button, away } = parts(page);
    await studio.selectLayer(0);
    await page.keyboard.press("Control+k");
    await ask(page, "Polish this card");
    await ask(page, "Make the gap larger");
    const waiting = box.getByRole("list", { name: "Waiting requests" });
    await expect(waiting).toContainText("Make the gap larger");
    await open(page, studio, "second.tsx", "Other screen");
    await studio.selectLayer(2);
    await expect(waiting).toHaveCount(0, { timeout: 40_000 });
    await expect(away).toContainText("Draft in profile.tsx", {
      timeout: 40_000,
    });
    await away.getByRole("button", { name: "Go to profile" }).click();
    await expect(box).toContainText("The gap is 28px now", { timeout: 40_000 });
    await button("Save").click();
    await expect.poll(studio.read).toContain("gap={28}");
    expect(readFileSync(fileOf(studio, "second.tsx"), "utf8")).toBe(second);
  });
  test("a request for another screen waits for its turn", async ({
    studio,
    page,
  }) => {
    const { box, in: button, away } = parts(page);
    await studio.selectLayer(0);
    await page.keyboard.press("Control+k");
    await ask(page, "Polish this card");
    await expect(box).toHaveAttribute("data-phase", "working");
    await open(page, studio, "second.tsx", "Other screen");
    await studio.selectLayer(0);
    await expect(away).toContainText("The agent works on profile.tsx");
    await ask(page, "Make the gap larger");
    await expect(
      box.getByRole("list", { name: "Waiting requests" }),
    ).toContainText("Make the gap larger");
    // Whoever leaves meanwhile does not change what it is about.
    await away.getByRole("button", { name: "Go to profile" }).click();
    await expect(studio.screen().getByText("Lin Park")).toBeVisible();
    await expect(
      box.getByRole("list", { name: "Waiting requests" }),
    ).toContainText("second.tsx");
    await expect(button("Save")).toBeVisible({ timeout: 40_000 });
    await expect(box).toContainText("This is calmer now");

    await open(page, studio, "second.tsx", "Other screen");
    await expect(button("Save")).toBeVisible({ timeout: 40_000 });
    await expect(studio.node(0)).toHaveCSS("row-gap", "24px");
    await button("Save").click();
    await expect
      .poll(() => readFileSync(fileOf(studio, "second.tsx"), "utf8"))
      .toBe(second.replace("{16}", "{24}"));
    expect(studio.read()).toBe(source);
  });
  test("a screen gets its own draft, and never another one to save meanwhile", async ({
    studio,
    page,
  }) => {
    const { box, in: button, away, dock } = parts(page);
    await studio.selectLayer(0);
    await page.keyboard.press("Control+k");
    await ask(page, "Polish this card");
    await expect(box).toHaveAttribute("data-phase", "working");
    await open(page, studio, "second.tsx", "Other screen");
    await studio.selectLayer(0);
    await ask(page, "Make the gap larger");
    // The list of conversations comes late, and before the agent knew of its task.
    await page.evaluate(() => {
      const { fetch } = window;
      const held = new Promise<void>((resolve) =>
        window.addEventListener("answer", () => resolve(), { once: true }),
      );
      window.fetch = async (url, init) => {
        const response = await fetch(url, init);
        if (init?.method === "POST" || !String(url).endsWith("/agent/chats"))
          return response;
        const { chats } = await response.json();
        await held;
        return Response.json({
          chats: chats.map((c: { title: string }) =>
            c.title === "Make the gap larger" ? { ...c, task: null } : c,
          ),
        });
      };
    });
    await away.getByRole("button", { name: "Go to profile" }).click();
    await expect(studio.screen().getByText("Lin Park")).toBeVisible();
    await page.keyboard.press("Control+j");
    await expect(dock).toHaveCount(2, { timeout: 40_000 });

    await open(page, studio, "second.tsx", "Other screen");
    await expect(box).toContainText("Opening the draft of this screen…");
    await expect(button("Save")).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event("answer")));
    await expect(box).toContainText("The gap is 24px now");
    await button("Save").click();
    await expect
      .poll(() => readFileSync(fileOf(studio, "second.tsx"), "utf8"))
      .toBe(second.replace("{16}", "{24}"));
    expect(studio.read()).toBe(source);
  });
});
