import { execFileSync } from "node:child_process";
import type { Page } from "@playwright/test";
import { expect, Studio, test } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack gap={16} padding={24} width={400}>
      <Stack direction="row" gap={12}>
        <Text>Lin Park</Text>
        <Text variant="muted">Designer</Text>
      </Stack>
    </Stack>
  );
}
`;
const withFollow = `import { useState } from "react";
import { Stack, Text, Button } from "@lesomnus/nox";

export default function ProfileCard() {
  const [following, setFollowing] = useState(false);
  const toggleFollow = () => {
    setFollowing((value) => !value);
  };
  return (
    <Stack gap={16} padding={24} width={400}>
      <Stack direction="row" gap={12}>
        <Text>Lin Park</Text>
        <Text variant="muted">Designer</Text>
      </Stack>
      <Button onClick={toggleFollow}>
        {following ? "Following" : "Follow"}
      </Button>
    </Stack>
  );
}
`;
test.use({ source, agent: "scripted" });

/** The parts of the page that the assistant and the history add. */
const parts = (page: Page) => ({
  input: page.getByRole("textbox", { name: "Request" }),
  chat: page.getByRole("log", { name: "Conversation" }),
  banner: page.locator(".holder-banner"),
  badge: page.locator(".editor-badge"),
  art: page.frameLocator(".art iframe"),
  gap: page.getByRole("spinbutton", { name: "Gap", exact: true }),
  button: (name: string) => page.getByRole("button", { name, exact: true }),
});
async function ask(page: Page, prompt: string) {
  const { input } = parts(page);
  if (!(await input.isVisible())) await page.keyboard.press("Control+j");
  await input.fill(prompt);
  await input.press("Enter");
}
/** The question about new code, which has one place: the chat of the window that asked. */
const code = (page: Page) =>
  page.getByRole("region", { name: "Run this code to preview it" });
/** The properties stay in sight next to the chat. */
async function sideBySide(page: Page) {
  await page.getByRole("button", { name: "Show panels side by side" }).click();
}
/** The same screen in the window of somebody else. */
async function another(studio: Studio) {
  const context = await studio.page.context().browser()!.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(studio.url);
  await expect(page.getByRole("treeitem").first()).toBeVisible({
    timeout: 20_000,
  });
  return page;
}
async function openHistory(page: Page) {
  await parts(page).button("History").first().click();
  return page.getByRole("region", { name: "Saved changes" });
}

test("a request is delegated, reviewed, saved, and undone and redone as one step", async ({
  studio,
  page,
}) => {
  const other = await another(studio);
  await studio.selectLayer(0);
  const mine = parts(page);
  const theirs = parts(other);
  await expect(mine.badge).toHaveText("You can edit");
  await sideBySide(page);
  await ask(page, "Add a follow button");

  // New code waits for a person, in every window.
  const card = code(page);
  await expect(card).toContainText("Until you run it");
  await expect(mine.banner).toContainText("New code waits for you");
  await expect(mine.chat).toContainText("Added state following to ProfileCard");
  await expect(mine.art.getByRole("button")).toHaveCount(0);
  await expect(theirs.badge).toHaveText("Waits for review");
  await expect(theirs.banner).toContainText("View only");
  await expect(theirs.button("Run code")).toHaveCount(0);
  await expect(mine.gap).toBeDisabled();
  await card.getByRole("button", { name: "Run code" }).click();
  for (const { art } of [mine, theirs])
    await expect(art.getByRole("button")).toHaveText("Follow");
  const added = page.getByRole("treeitem", { name: /Button/ });
  await expect(
    added.getByRole("img", { name: "Added by the agent" }),
  ).toBeVisible();
  await expect(page.locator('.agent-mark[data-mark="added"]')).toBeVisible();
  expect(studio.read()).toBe(source);

  const review = page.getByRole("region", { name: "Ready for you to review" });
  const draft = page.getByRole("region", { name: "Changes in this draft" });
  await expect(draft).toContainText("Added ProfileCard.toggleFollow");
  await expect(page.locator(".save-state")).toHaveText(
    "Shows changes that are not saved yet",
  );
  await draft.getByRole("button", { name: "Show code" }).click();
  await expect(draft.getByRole("figure")).toContainText("const toggleFollow");
  await review.getByRole("button", { name: "Save" }).click();
  await studio.saved(withFollow);
  await expect(mine.badge).toHaveText("You can edit");
  await expect(mine.gap).toBeEnabled();
  await expect(page.locator(".agent-mark")).toHaveCount(0);

  const history = await openHistory(page);
  await expect(history.getByRole("listitem")).toHaveCount(1);
  await expect(history).toContainText("Add a follow button");
  await expect(history).toContainText("Scripted agent");
  await history.getByRole("button", { name: /follow button/ }).click();
  await expect(history).toContainText("useState from react");

  await page.locator(".studio-status").click();
  await page.keyboard.press("Control+z");
  await studio.saved(source);
  await expect(history).toContainText("Undone");
  await expect(theirs.art.getByRole("button")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await studio.saved(withFollow);
  await mine.chat.getByRole("button", { name: "Undo this change" }).click();
  await studio.saved(source);

  // The conversation is there again after a reload.
  await page.reload();
  await expect(mine.chat).toContainText("Added a follow button", {
    timeout: 20_000,
  });
  await mine.button("New chat").click();
  await expect(mine.button("Make this section more compact")).toBeVisible();
  await other.context().close();
});

test("a refused permission keeps the agent inside its scope", async ({
  studio,
  page,
}) => {
  const { button, art, chat } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+j");
  await page.getByRole("button", { name: /^Add interactive behavior/ }).click();
  await ask(page, "Add a follow button");
  const request = page.getByRole("region", {
    name: "Scripted agent asks for more",
  });
  await expect(request).toContainText("needs its own state and a handler");
  await expect(request.getByRole("listitem")).toHaveText([
    "Add interactive behavior",
  ]);
  await request.getByRole("button", { name: "Refuse" }).click();
  await expect(chat).toContainText("You refused interactive behavior");

  // A plain button is a design edit, which the scope allows and which may show at once.
  await expect(art.getByRole("button")).toBeVisible();
  await expect(code(page)).toHaveCount(0);
  await button("Save").first().click();
  await expect(page.locator(".save-state")).toContainText("Saved to");
  expect(studio.read()).toContain('<Button type="button">');
  expect(studio.read()).not.toContain("useState");
});

test("a granted permission lets the agent go on", async ({ studio, page }) => {
  const { button, chat } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+j");
  await page.getByRole("button", { name: /^Add interactive behavior/ }).click();
  await ask(page, "Add a follow button");
  await button("Allow").click();
  await expect(chat).toContainText("You allowed interactive behavior");
  await code(page).getByRole("button", { name: "Run code" }).click();
  await button("Save").first().click();
  await studio.saved(withFollow);

  await ask(page, "Stack these fields below 480px");
  await code(page).getByRole("button", { name: "Run code" }).click();
  // The row is in a frame of 400px.
  const row = page.frameLocator(".art iframe").locator('[data-nox-node="n1"]');
  await expect(row).toHaveCSS("flex-direction", "column");
  await button("Save").first().click();
  const flat = '      <Stack direction="row" gap={12}>';
  const stacked = `      <Stack
        direction="row"
        gap={12}
        below={{ width: 480, direction: "column", align: "stretch" }}
      >`;
  expect(withFollow).toContain(flat);
  await studio.saved(withFollow.replace(flat, stacked));
});

test("stopping brings back the screen, the file and the controls", async ({
  studio,
  page,
}) => {
  const { banner, badge, gap, chat, art } = parts(page);
  process.env.NOX_STUDIO_SCRIPTED_PACE = "90000";
  try {
    await studio.selectLayer(0);
    await sideBySide(page);
    await ask(page, "Make this section more compact");
    const root = art.locator('[data-nox-node="n0"]');
    // The draft shows before anything is saved.
    await expect(root).toHaveCSS("gap", "8px");
    await expect(banner).toContainText(
      "Scripted agent is working. You can edit when it is done.",
    );
    await expect(badge).toHaveText("Scripted agent is editing");
    await expect(gap).toBeDisabled();
    // Looking around still works, and changing does not.
    await studio.selectLayer(1);
    await expect(gap).toHaveValue("12");
    await expect(page.locator(".handle")).toHaveCount(0);
    await page.keyboard.press("Delete");
    await expect(studio.layers()).toHaveCount(4);
    expect(studio.read()).toBe(source);

    await banner.getByRole("button", { name: "Stop" }).click();
    await expect(root).toHaveCSS("gap", "16px");
    await expect(chat).toContainText("Discarded. The file is as it was.");
    await expect(badge).toHaveText("You can edit");
    await expect(banner).toHaveCount(0);
    expect(studio.read()).toBe(source);
    await studio.field("gap").fill("20");
    await studio.field("gap").press("Enter");
    await studio.saved(source.replace("gap={12}", "gap={20}"));
  } finally {
    delete process.env.NOX_STUDIO_SCRIPTED_PACE;
  }
});

test("a dying agent gives the file back and its draft goes away", async ({
  studio,
  page,
}) => {
  const { gap, badge, chat, art } = parts(page);
  process.env.NOX_STUDIO_SCRIPTED_PACE = "2000";
  try {
    await studio.selectLayer(0);
    await sideBySide(page);
    await ask(page, "Make this section more compact");
    const root = art.locator('[data-nox-node="n0"]');
    await expect(root).toHaveCSS("gap", "8px");
    // Its adapter is a child of this process, like the Vite server of the test.
    const pid = String(process.pid);
    execFileSync("pkill", ["-KILL", "-P", pid, "-f", "nox-studio-mcp"]);
    await expect(chat.getByRole("alert")).toContainText(
      "The agent stopped unexpectedly.",
    );
    await expect(root).toHaveCSS("gap", "16px");
    await expect(chat).toContainText("The file is as it was.");
    await expect(badge).toHaveText("You can edit");
    await expect(gap).toBeEnabled();
    expect(studio.read()).toBe(source);
    // Slow steps were only for the agent to die between them.
    delete process.env.NOX_STUDIO_SCRIPTED_PACE;
    await chat.getByRole("button", { name: "Try again" }).click();
    await parts(page).button("Save").first().click();
    await studio.saved(
      source.replace("gap={16} padding={24}", "gap={8} padding={12}"),
    );
  } finally {
    delete process.env.NOX_STUDIO_SCRIPTED_PACE;
  }
});

test("a second person can look around but not edit during an edit", async ({
  studio,
  page,
}) => {
  const other = await another(studio);
  const theirs = parts(other);
  await expect(theirs.badge).toHaveText("You can edit");
  await other.getByRole("treeitem").nth(1).click();
  await studio.selectLayer(0);
  await studio.dragBy(studio.button("Resize right"), 20, 0);

  await expect(theirs.badge).toHaveText("View only");
  await expect(theirs.banner).toContainText("Window 1 is editing");
  await expect(theirs.gap).toBeDisabled();
  await expect(theirs.gap).toHaveValue("12");
  await expect(theirs.button("Undo")).toBeDisabled();
  await expect(theirs.button("Insert")).toBeDisabled();
  await other.keyboard.press("Control+d");
  await other.getByRole("treeitem").nth(2).click();
  await expect(other.getByRole("treeitem").nth(2)).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // Looking includes selecting several layers and copying them, and nothing that writes.
  await other
    .getByRole("treeitem")
    .nth(3)
    .click({ modifiers: ["Shift"] });
  await expect(other.getByRole("treeitem", { selected: true })).toHaveCount(2);
  await other.getByRole("button", { name: "Layer actions" }).click();
  const item = (name: string) =>
    other.getByRole("menuitem", { name, exact: true });
  await expect(item("Copy as TSX")).toBeEnabled();
  for (const name of ["Cut", "Paste", "Duplicate", "Delete", "Wrap in Stack"])
    await expect(item(name)).toBeDisabled();
  await other.keyboard.press("Escape");
  await other.keyboard.press("Shift+A");
  await other.keyboard.press("Delete");
  await other.keyboard.press("/");
  await expect(other.getByRole("dialog")).toHaveCount(0);
  await expect(other.getByRole("treeitem")).toHaveCount(4);
  await openHistory(other);
  await expect(other.getByRole("region", { name: "Files" })).toContainText(
    "Window 1 is editing",
  );
  expect(studio.read()).toBe(source);

  await page.mouse.up();
  await studio.saved(source.replace("width={400}", "width={420}"));
  await expect(theirs.badge).toHaveText("You can edit");
  await expect(theirs.banner).toHaveCount(0);
  await other.getByRole("treeitem").nth(1).click();
  await theirs.gap.fill("20");
  await theirs.gap.press("Enter");
  await studio.saved(
    source
      .replace("width={400}", "width={420}")
      .replace("gap={12}", "gap={20}"),
  );
  await other.context().close();
});

test("the history has one entry per edit and says what an outside save ended", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  for (const value of ["20", "28"]) {
    await studio.field("gap").fill(value);
    await studio.field("gap").press("Enter");
    await studio.saved(source.replace("gap={12}", `gap={${value}}`));
  }
  const history = await openHistory(page);
  const entries = history.getByRole("listitem");
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toContainText("You");
  await entries.first().getByRole("button", { name: "Undo" }).click();
  await studio.saved(source.replace("gap={12}", "gap={20}"));
  await entries.first().getByRole("button", { name: "Redo" }).click();
  await studio.saved(source.replace("gap={12}", "gap={28}"));

  studio.write(source.replace("Lin Park", "Park Rin"));
  await expect(history).toContainText("a file was saved outside Studio");
  await expect(entries).toHaveCount(2);
  await expect(
    history.getByRole("button", { name: "Undo", exact: true }),
  ).toHaveCount(0);
  await expect(parts(page).button("Undo")).toBeDisabled();
});

test.describe("without an assistant", () => {
  test.use({ agent: "off" });
  test("the panel explains the setup, and an external agent can take a request", async ({
    studio,
    page,
  }) => {
    const { button, input, badge } = parts(page);
    await studio.selectLayer(1);
    await button("Assistant").click();
    const aside = page.getByRole("heading", { name: "Connect an assistant" });
    await expect(aside).toBeVisible();
    for (const text of [
      "ANTHROPIC_API_KEY",
      "NOX_STUDIO_CLAUDE_LOGIN=1",
      "NOX_STUDIO_AGENT=codex",
      "NOX_STUDIO_CODEX_LOGIN=1",
    ])
      await expect(page.getByText(text, { exact: true })).toBeVisible();
    await expect(page.locator(".setup")).toContainText("email address");
    const config = JSON.parse(
      await page.getByLabel("MCP configuration", { exact: true }).innerText(),
    ).mcpServers["nox-studio"];

    // Somebody's own agent, started the way the panel says.
    const [{ Client }, { StdioClientTransport }] = await Promise.all([
      import("@modelcontextprotocol/client"),
      import("@modelcontextprotocol/client/stdio"),
    ]);
    const env = { ...(process.env as Record<string, string>), ...config.env };
    const client = new Client({ name: "outside", version: "1" });
    await client.connect(new StdioClientTransport({ ...config, env }));
    const use = async (name: string, args: Record<string, unknown> = {}) => {
      const { content } = await client.callTool({ name, arguments: args });
      return JSON.parse((content as { text: string }[])[0].text);
    };
    try {
      await use("studio_documents");
      await page.getByRole("combobox", { name: "Agent" }).click();
      await page.getByRole("option", { name: "AI agent" }).click();
      await input.fill("Give this row more room");
      await input.press("Enter");
      await expect(badge).toHaveText("AI agent is editing");
      const { may_change } = await use("studio_task");
      const { path } = may_change.targets[0];
      const { revision } = await use("studio_read", { path });
      const command = { type: "set", id: "n1", name: "gap", value: 24 };
      await use("studio_edit", { path, revision, commands: [command] });
      await use("studio_commit", { note: "The row has `24px` **now**." });
      const review = page.getByRole("region", {
        name: "Ready for you to review",
      });
      const draft = page.getByRole("region", { name: "Changes in this draft" });
      await expect(draft).toContainText("The row has 24px now.");
      await expect(draft.locator("strong")).toHaveText("now");

      // More on the same draft goes to the same agent.
      const again = use("studio_task", { wait_seconds: 30 });
      await input.fill("Even more, please");
      await input.press("Enter");
      const status = page.getByText("has not gone on with this yet");
      await expect(status).toBeVisible();
      expect(await again).toMatchObject({ asked_since: ["Even more, please"] });
      const now = await use("studio_read", { path });
      const more = { type: "set", id: "n1", name: "gap", value: 32 };
      await use("studio_edit", {
        path,
        revision: now.revision,
        commands: [more],
      });
      await use("studio_commit", { note: "Now it has 32px." });
      await expect(status).toBeHidden();
      await review.getByRole("button", { name: "Save" }).click();
      await studio.saved(source.replace("gap={12}", "gap={32}"));

      // An answer needs no change.
      await input.fill("Link it to our office");
      await input.press("Enter");
      await expect(badge).toHaveText("AI agent is editing");
      await use("studio_commit", { note: "What is the **address**?" });
      const answer = page.getByRole("status").filter({ hasText: "What is" });
      await expect(answer).toHaveText("What is the address?");
      await expect(answer.locator("strong")).toHaveText("address");
    } finally {
      await client.close();
    }
  });
});
