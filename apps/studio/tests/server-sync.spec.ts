import { test, expect, type Page, type Route } from "@playwright/test";
import {
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { basename, resolve } from "node:path";
import { createServer, type ViteDevServer } from "vite";
import type { EditCommand, Gesture } from "../src/client";
import { freePort } from "./studio";

type Nox = {
  client: import("../src/client").StudioClient;
  edit: import("../src/client").EditSession;
  shown: string[];
  gesture?: Gesture;
};
declare const window: Window & { nox: Nox };

const root = resolve("apps/studio");
const original = `import { Stack, Text } from "@lesomnus/nox";

export default function Screen() {
  return (
    <Stack direction="row" gap={8} width={400}>
      <Text>A</Text>
      <Text>나 🎨</Text>
      <Text>C</Text>
    </Stack>
  );
}
`;
const gap = (value: number): EditCommand => ({
  type: "set",
  id: "n0",
  name: "gap",
  value,
});

test.describe.configure({ timeout: 240_000 });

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
  // A Studio that is open on this checkout keeps its own journal.
  process.env.NOX_STUDIO_STATE_DIR = resolve(dir, "state");
  vite = await createServer({
    configFile: resolve(root, "vite.config.ts"),
    cacheDir: resolve(dir, "vite"),
    logLevel: "silent",
    server: { port: await freePort() },
  });
  delete process.env.NOX_STUDIO_STATE_DIR;
  await vite.listen();
  const { port } = vite.httpServer!.address() as AddressInfo;
  url = `http://127.0.0.1:${port}/src/client/harness.html`;
});
test.afterAll(async () => {
  await vite?.close();
  rmSync(dir, { recursive: true, force: true });
});
test.beforeEach(() => writeFileSync(file, original));

const card = (page: Page) => page.locator(".art > div");
const revision = (page: Page) =>
  page.evaluate(() => window.nox.edit.getState().revision);

async function open(page: Page) {
  page.setDefaultTimeout(10_000);
  // The server starts with an empty cache. On a busy machine, even its first answer can take longer
  // than 10 s, and the modules after it most of a minute. The card is there once the page is ready.
  await page.goto(url, { waitUntil: "commit", timeout: 60_000 });
  await expect(card(page)).toHaveText("A나 🎨C", { timeout: 90_000 });
  await expect(card(page)).toHaveCSS("gap", "8px");
  await page.waitForFunction(() => !window.nox.edit.getState().busy);
}

/** Two people, each with their own browser session. */
async function pair(page: Page) {
  const context = await page.context().browser()!.newContext();
  const other = await context.newPage();
  await open(page);
  await open(other);
  return other;
}

/** Shows a new position of the open drag, or starts one. */
const drag = (page: Page, command: EditCommand) =>
  page.evaluate((command) => {
    window.nox.gesture ??= window.nox.edit.gesture();
    window.nox.gesture.update(command);
  }, command);
const finish = (page: Page, how: "commit" | "cancel") =>
  page.evaluate(async (how) => {
    const { gesture } = window.nox;
    window.nox.gesture = undefined;
    await gesture![how]();
  }, how);

/** Holds the answer to one request. The server has already done what it asks. */
async function delay(page: Page, op: string) {
  let hold: (route: Route) => void;
  const held = new Promise<Route>((resolve) => (hold = resolve));
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/__nox/server/v1/rpc", async (route) => {
    if (route.request().postDataJSON().op !== op) return route.continue();
    const response = await route.fetch();
    hold(route);
    await gate;
    await route.fulfill({ response });
  });
  return { held, release };
}

test("a second browser follows a drag, its cancellation and its commit", async ({
  page,
}) => {
  const other = await pair(page);
  const start = await revision(page);
  for (const value of [12, 16, 20]) {
    await drag(page, gap(value));
    await expect(card(other)).toHaveCSS("gap", value + "px");
  }
  await expect(card(page)).toHaveCSS("gap", "20px");
  expect(read()).toBe(original);
  expect(
    await other.evaluate(() => window.nox.edit.getState().pendingTask?.state),
  ).toBe("editing");

  await finish(page, "cancel");
  for (const p of [page, other]) {
    await expect(card(p)).toHaveCSS("gap", "8px");
    await expect.poll(() => revision(p)).toBe(start);
  }
  expect(read()).toBe(original);

  await drag(page, gap(30));
  await drag(page, gap(24));
  await finish(page, "commit");
  const saved = original.replace("gap={8}", "gap={24}");
  expect(read()).toBe(saved);
  for (const p of [page, other]) {
    await expect(card(p)).toHaveCSS("gap", "24px");
    // The preview, the model and the file are the same version.
    await expect
      .poll(() =>
        p.evaluate(() => {
          const { edit, shown } = window.nox;
          const { revision, savedRevision, overlay } = edit.getState();
          return [shown.at(-1) === revision, savedRevision, overlay.length];
        }),
      )
      .toEqual([true, await revision(page), 0]);
  }
  // One drag is one step.
  await page.evaluate(() => window.nox.edit.undo());
  expect(read()).toBe(original);
  await expect(card(other)).toHaveCSS("gap", "8px");
  await other.context().close();
});

test("a drop shows once, whichever of the answer and the preview is first", async ({
  page,
}) => {
  await open(page);
  const drop = () =>
    page.evaluate(
      () => void window.nox.edit.move("n1", "n3").catch(() => undefined),
    );
  const settled = () =>
    page.waitForFunction(() => !window.nox.edit.getState().busy);

  // The preview is first.
  const before = await revision(page);
  const { held, release } = await delay(page, "task.run");
  const shown = await page.evaluate(() => window.nox.shown.length);
  await drop();
  await expect(card(page)).toHaveText("나 🎨CA");
  await held;
  await page.waitForFunction((n) => window.nox.shown.length > n, shown);
  await expect(card(page)).toHaveText("나 🎨CA");
  release();
  await settled();
  await expect(card(page)).toHaveText("나 🎨CA");
  await expect.poll(read).not.toBe(original);
  await page.unroute("**/__nox/server/v1/rpc");
  await page.evaluate(() => window.nox.edit.undo());
  await expect(card(page)).toHaveText("A나 🎨C");
  await page.waitForFunction(
    (revision) => window.nox.shown.at(-1) === revision,
    before,
  );

  // The answer is first.
  let load = () => {};
  const loading = new Promise<void>((resolve) => (load = resolve));
  await page.route(`**/${basename(dir)}/screen.tsx?t=*`, async (route) => {
    await loading;
    await route.continue();
  });
  await drop();
  await expect(card(page)).toHaveText("나 🎨CA");
  await settled();
  expect(read()).not.toBe(original);
  expect(await page.evaluate(() => window.nox.shown.at(-1))).toBe(before);
  await expect(card(page)).toHaveText("나 🎨CA");
  load();
  await page.waitForFunction(
    (revision) => window.nox.shown.at(-1) !== revision,
    before,
  );
  await expect(card(page)).toHaveText("나 🎨CA");
});

test("a scrub shows at once and goes back when the server refuses it", async ({
  page,
}) => {
  const other = await pair(page);
  const { held, release } = await delay(page, "task.run");
  await other.evaluate(() => window.nox.edit.lock());
  await page.evaluate(
    () => void window.nox.edit.set("n0", "width", 500).catch(() => undefined),
  );
  await expect(card(page)).toHaveCSS("width", "500px");
  await held;
  await expect(card(page)).toHaveCSS("width", "500px");
  release();
  await expect(card(page)).toHaveCSS("width", "400px");
  await expect(page.locator("#problem")).not.toBeEmpty();
  expect(read()).toBe(original);
  await other.evaluate(() => window.nox.edit.unlock());
  await other.context().close();
});

test("a save from an IDE ends a drag and wins", async ({ page }) => {
  const other = await pair(page);
  await drag(page, gap(20));
  await expect(card(other)).toHaveCSS("gap", "20px");
  const external = original.replace("gap={8}", "gap={2}").replace("C", "D");
  // IDEs replace the file.
  writeFileSync(file + ".tmp", external);
  renameSync(file + ".tmp", file);
  for (const p of [page, other]) {
    await expect(card(p)).toHaveText("A나 🎨D");
    await expect(card(p)).toHaveCSS("gap", "2px");
  }
  await expect(page.locator("#problem")).toContainText("Source changed");
  await expect(other.locator("#problem")).toBeEmpty();
  await expect(finish(page, "commit")).rejects.toThrow("Source changed");
  expect(read()).toBe(external);
  // Work goes on from the new content.
  await page.evaluate(() => window.nox.edit.set("n0", "gap", 6));
  expect(read()).toBe(external.replace("gap={2}", "gap={6}"));
  await expect(card(other)).toHaveCSS("gap", "6px");
  await other.context().close();
});

test("a broken screen keeps the last good one and explains itself", async ({
  page,
}) => {
  const other = await pair(page);
  const both = [page, other];
  const broken: [string, string, string][] = [
    ["syntax", original.replace("</Stack>", ""), "syntax: "],
    [
      "import",
      `import { missing } from "./missing";\n${original.replace("<Text>A", "<Text>{missing}")}`,
      "transform: ",
    ],
    [
      "render",
      original.replace("<Text>A", "<Text>{(undefined as any).name}"),
      "render: ",
    ],
    [
      "evaluation",
      original + `throw new Error("not today");\n`,
      "render: not today",
    ],
  ];
  for (const [name, source, message] of broken) {
    await test.step(name, async () => {
      writeFileSync(file, source);
      for (const p of both) {
        await expect(p.locator("#diagnostics")).toContainText(message);
        await expect(card(p)).toHaveText("A나 🎨C");
      }
      const next = original.replace("gap={8}", `gap={${name.length}}`);
      writeFileSync(file, next);
      for (const p of both) {
        await expect(card(p)).toHaveCSS("gap", name.length + "px");
        await expect(p.locator("#diagnostics")).toBeEmpty();
      }
      writeFileSync(file, original);
      for (const p of both) await expect(card(p)).toHaveCSS("gap", "8px");
    });
  }
  // A missing file that appears is enough.
  writeFileSync(file, broken[1][1]);
  await expect(page.locator("#diagnostics")).toContainText("transform: ");
  writeFileSync(resolve(dir, "missing.ts"), `export const missing = "M";\n`);
  for (const p of both) {
    await expect(card(p)).toHaveText("M나 🎨C");
    await expect(p.locator("#diagnostics")).toBeEmpty();
  }
  await other.context().close();
});

test("a reload and a crash of the server lead to the saved content", async ({
  page,
}) => {
  const other = await pair(page);
  await drag(page, gap(20));
  await expect(card(other)).toHaveCSS("gap", "20px");
  const session = await page.evaluate(() => window.nox.client.session);
  await page.reload();
  for (const p of [page, other]) await expect(card(p)).toHaveCSS("gap", "8px");
  expect(await page.evaluate(() => window.nox.client.session)).toBe(session);

  await drag(page, gap(20));
  await expect(card(other)).toHaveCSS("gap", "20px");
  type Running = Map<string, { server: Promise<{ pid: number }> }>;
  const servers = (globalThis as Record<symbol, unknown>)[
    Symbol.for("nox-studio-edit-servers")
  ] as Running;
  const { pid } = await [...servers.values()][0].server;
  process.kill(pid, "SIGKILL");
  const later = original.replace("gap={8}", "gap={3}");
  writeFileSync(file, later);
  for (const p of [page, other])
    await expect(card(p)).toHaveCSS("gap", "3px", { timeout: 15_000 });
  await expect(page.locator("#problem")).toContainText("restarted");
  await page.evaluate(() => window.nox.edit.set("n0", "gap", 4));
  expect(read()).toBe(original.replace("gap={8}", "gap={4}"));
  await expect(card(other)).toHaveCSS("gap", "4px");
  await other.context().close();
});

test("only pages of this server reach the edit server, and none sees its token", async ({
  page,
}) => {
  const seen: string[] = [];
  page.on("request", async (r) => {
    seen.push(r.url(), JSON.stringify(await r.allHeaders().catch(() => ({}))));
  });
  page.on("response", async (r) => {
    seen.push(JSON.stringify(r.headers()));
    seen.push(await r.text().catch(() => ""));
  });
  page.on("websocket", (socket) => {
    seen.push(socket.url());
    socket.on("framereceived", (f) => seen.push(String(f.payload)));
  });
  await open(page);
  await page.evaluate(() => window.nox.edit.set("n0", "gap", 5));
  type Running = Map<
    string,
    { server: Promise<{ current: { token: string; agentToken: string } }> }
  >;
  const servers = (globalThis as Record<symbol, unknown>)[
    Symbol.for("nox-studio-edit-servers")
  ] as Running;
  const { current } = await [...servers.values()][0].server;
  expect(seen.length).toBeGreaterThan(20);
  expect(seen.some((text) => text.includes(current.token))).toBe(false);
  expect(seen.some((text) => text.includes(current.agentToken))).toBe(false);

  const { port } = new URL(url);
  const status = (headers: Record<string, string>, op = "rpc") =>
    new Promise<number | undefined>((resolve, reject) => {
      const sent = request(
        {
          host: "127.0.0.1",
          port,
          path: "/__nox/server/v1/" + op,
          method: op === "rpc" ? "POST" : "GET",
          headers,
        },
        (answer) => {
          answer.resume();
          resolve(answer.statusCode);
        },
      );
      sent.on("error", reject);
      sent.end(op === "rpc" ? "{}" : undefined);
    });
  const host = "127.0.0.1:" + port;
  const json = { "content-type": "application/json" };
  // The body is not a valid request, so passing the proxy means 400.
  expect(await status({ ...json, host, origin: "http://" + host })).toBe(400);
  expect(await status({ ...json, host })).toBe(403);
  expect(await status({ ...json, host, origin: "http://evil.test" })).toBe(403);
  const rebound = "evil.test:" + port;
  expect(
    await status({ ...json, host: rebound, origin: "http://" + rebound }),
  ).toBe(403);
  const socket = {
    host,
    connection: "Upgrade",
    upgrade: "websocket",
    "sec-websocket-version": "13",
    "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
  };
  // Without a session the edit server itself refuses.
  const own = { ...socket, origin: "http://" + host };
  expect(await status(own, "events")).toBe(401);
  const foreign = { ...socket, origin: "http://evil.test" };
  expect(await status(foreign, "events")).toBe(403);
});
