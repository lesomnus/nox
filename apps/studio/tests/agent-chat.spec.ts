import { test, expect, type Page } from "@playwright/test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { createServer, type ViteDevServer } from "vite";

type Studio = typeof import("../src/client");
declare const window: Window & {
  nox: {
    client: import("../src/client").StudioClient;
    edit: import("../src/client").EditSession;
  };
  studio: Studio;
  chat: import("../src/client").Chat;
};

const root = resolve("apps/studio");
const original = `import { Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack gap={8} width={400}>
      <Text>박린 🎨</Text>
      <Text variant="muted">Designer</Text>
    </Stack>
  );
}
`;

let dir: string;
let file: string;
let vite: ViteDevServer;
let url: string;
const read = () => readFileSync(file, "utf8");

test.beforeAll(async () => {
  dir = mkdtempSync(resolve(root, ".screen-"));
  file = resolve(dir, "screen.tsx");
  writeFileSync(file, original);
  process.env.NOX_SCREEN = file;
  process.env.NOX_STUDIO_STATE_DIR = resolve(dir, "state");
  process.env.NOX_STUDIO_AGENT = "scripted";
  vite = await createServer({
    configFile: resolve(root, "vite.config.ts"),
    cacheDir: resolve(dir, "vite"),
    logLevel: "silent",
    server: { port: 0 },
  });
  delete process.env.NOX_STUDIO_STATE_DIR;
  delete process.env.NOX_STUDIO_AGENT;
  await vite.listen();
  const { port } = vite.httpServer!.address() as AddressInfo;
  url = `http://127.0.0.1:${port}/src/client/harness.html`;
});
test.afterAll(async () => {
  await vite?.close();
  rmSync(dir, { recursive: true, force: true });
});

const card = (page: Page) => page.locator(".art > div");
const button = (page: Page) => page.locator(".art").getByRole("button");

async function open(page: Page) {
  page.setDefaultTimeout(10_000);
  // The server may not have built anything yet.
  await page.goto(url, { timeout: 40_000 });
  await expect(card(page)).toHaveText("박린 🎨Designer", { timeout: 40_000 });
  await page.evaluate(async () => {
    const path = "/src/client/index.ts";
    window.studio = await import(/* @vite-ignore */ path);
  });
}

/** Selects the title and asks for something, like a chat panel does. */
const ask = (page: Page, prompt: string) =>
  page.evaluate(async (prompt) => {
    const { client, edit } = window.nox;
    const { studio } = window;
    const { revision } = edit.getState();
    const selection = await studio.publishSelection(client, {
      document: edit.document,
      revision,
      node: "n1",
    });
    const scope = studio.defaultScope(selection!);
    if (window.chat) await window.chat.send(prompt, scope);
    else window.chat = await studio.startChat(client, { prompt, scope });
  }, prompt);
const outcome = (page: Page) =>
  expect.poll(() =>
    page.evaluate(() => {
      const { running, turns } = window.chat.getState();
      return running ? "running" : turns.at(-1)!.outcome;
    }),
  );
/** Runs one of the review helpers on the open task of the chat. */
const answer = (
  page: Page,
  how: "approveExecution" | "commitTask" | "discardTask",
) =>
  page.evaluate(async (how) => {
    const { client } = window.nox;
    const task = window.studio.openTask(client, window.chat.getState())!;
    await window.studio[how](client, task);
  }, how);

test("a chat edits the running screen after a person allows it, and undo takes it back", async ({
  page,
}) => {
  const seen: string[] = [];
  page.on("response", async (r) => {
    if (!r.url().includes("/events")) seen.push(await r.text().catch(() => ""));
  });
  const context = await page.context().browser()!.newContext();
  const other = await context.newPage();
  await open(page);
  await open(other);

  await ask(page, "add a follow button");
  await outcome(page).toBe("review");
  // Everybody knows about the task. Nobody runs its code.
  const task = () =>
    other.evaluate(() => {
      const [task] = window.studio.aiTasks(window.nox.client.state!);
      const { id, step, execution } = task;
      return { id, step, execution, phase: window.studio.taskPhase(task) };
    });
  await expect.poll(task).toMatchObject({
    phase: "review",
    execution: "pending",
  });
  await page.waitForTimeout(300);
  for (const p of [page, other]) await expect(button(p)).toHaveCount(0);
  const module = await page.evaluate(async () => {
    const urls = performance
      .getEntriesByType("resource")
      .map((r) => r.name)
      .filter((name) => name.includes("/screen.tsx"));
    return (await fetch(urls[0], { cache: "no-store" })).text();
  });
  expect(module).toContain("Designer");
  expect(module).not.toContain("toggleFollow");
  const { id, step } = await task();
  const foreign = await other.evaluate(
    async ({ id, step }) =>
      window.nox.client
        .call("task.execution.resolve", { task: id, step, approve: true })
        .catch((e) => e.code),
    { id, step },
  );
  expect(foreign).toBe("forbidden");

  await answer(page, "approveExecution");
  for (const p of [page, other]) await expect(button(p)).toHaveText("Follow");
  await button(other).click();
  await expect(button(other)).toHaveText("Following");
  expect(read()).toBe(original);

  // The next message goes on with the same task. A design edit keeps the permission.
  await ask(page, "make the gap larger");
  await outcome(page).toBe("review");
  for (const p of [page, other]) await expect(card(p)).toHaveCSS("gap", "16px");
  expect((await task()).id).toBe(id);
  await answer(page, "commitTask");
  const saved = read();
  expect(saved).toContain("gap={16}");
  expect(saved).toContain("const toggleFollow = () => {");
  expect(saved).toContain(
    'import { Stack, Text, Button } from "@lesomnus/nox"',
  );
  await expect(button(other)).toBeVisible();

  await page.evaluate(() => window.nox.edit.undo());
  expect(read()).toBe(original);
  for (const p of [page, other]) await expect(button(p)).toHaveCount(0);
  await page.evaluate(() => window.nox.edit.redo());
  expect(read()).toBe(saved);
  await page.evaluate(() => window.nox.edit.undo());

  // A design edit needs no permission to show, and the person can still say no.
  await ask(page, "change the title to 새 이름");
  await outcome(page).toBe("review");
  await expect(card(other)).toHaveText("새 이름Designer");
  await answer(page, "discardTask");
  await expect(card(other)).toHaveText("박린 🎨Designer");
  expect(read()).toBe(original);

  // The conversation is still there after a reload.
  await page.reload();
  await open(page);
  const turns = await page.evaluate(async () => {
    const { listChats, Chat } = window.studio;
    const [{ id }] = await listChats();
    const chat = new Chat(window.nox.client, id);
    await chat.seen(3);
    return chat.getState().turns.map((t) => t.prompt);
  });
  expect(turns).toHaveLength(3);

  type Running = Map<
    string,
    { server: Promise<{ current: { token: string; agentToken: string } }> }
  >;
  const servers = (globalThis as Record<symbol, unknown>)[
    Symbol.for("nox-studio-edit-servers")
  ] as Running;
  const { current } = await [...servers.values()][0].server;
  expect(seen.length).toBeGreaterThan(10);
  for (const secret of [current.token, current.agentToken])
    expect(seen.some((text) => text.includes(secret))).toBe(false);
  await context.close();
});
