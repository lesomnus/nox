import type { Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { board } from "./board";
import { expect, freePort, Studio, test as base } from "./studio";

/** How long Studio may take to be there again once the server answers, also on a busy machine. */
const BACK = 45_000;
/** Ten restarts take minutes, so a normal run has one of each kind. */
const LONG = !!process.env.NOX_STUDIO_LONG;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The dev server as somebody runs it, in a process that can be killed. */
class Server {
  private child: ChildProcess | undefined;
  constructor(
    readonly port: number,
    private env: NodeJS.ProcessEnv,
  ) {}
  url = () => `http://127.0.0.1:${this.port}/`;

  start() {
    const vite = resolve("node_modules/vite/bin/vite.js");
    const config = resolve("apps/studio/vite.config.ts");
    const child = spawn(
      process.execPath,
      [vite, "--config", config, "--port", `${this.port}`, "--strictPort"],
      { env: this.env, stdio: ["ignore", "pipe", "pipe"] },
    );
    this.child = child;
    let log = "";
    for (const out of [child.stdout, child.stderr])
      out.on("data", (data) => (log += data));
    return {
      /** Until the server answers. */
      answers: async () => {
        for (;;) {
          if (child.exitCode !== null || child.signalCode)
            throw new Error(`The server ended.\n${log}`);
          const answer = await fetch(this.url()).catch(() => undefined);
          if (answer?.ok) return;
          await pause(50);
        }
      },
    };
  }
  async stop(signal: NodeJS.Signals) {
    const child = this.child;
    if (!child || child.exitCode !== null || child.signalCode) return;
    const ended = new Promise((resolve) => child.once("exit", resolve));
    child.kill(signal);
    await ended;
  }
}

const test = base.extend<{ server: Server; live: Studio }>({
  // The one of the other tests runs in the process of the test.
  server: async ({}, use) => {
    const dir = mkdtempSync(resolve("apps/studio/.screen-"));
    const file = resolve(dir, "board.tsx");
    writeFileSync(file, board());
    const server = new Server(await freePort(), {
      ...process.env,
      NOX_SCREEN: file,
      NOX_STUDIO_STATE_DIR: resolve(dir, "state"),
      NOX_STUDIO_AGENT: "off",
      NOX_STUDIO_TYPES: "off",
    });
    try {
      await server.start().answers();
      await use(server);
    } finally {
      await server.stop("SIGTERM");
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  },
  live: async ({ server, page }, use) => {
    await page.goto(server.url());
    const [screen] = await page.evaluate(async () => [
      (await (await fetch("/__nox/screen")).json()).path as string,
    ]);
    const studio = new Studio(page, server.url(), resolve(screen));
    await back(studio);
    await use(studio);
  },
});

/** Which start of the server the document in the window came from. */
const servedBy = (page: Page) =>
  page.evaluate(() => globalThis.__noxBoot?.server).catch(() => undefined);

/** Studio is there with its layers and frames, connected, and loaded from the server that runs. */
async function back(studio: Studio) {
  const { page } = studio;
  const until = { timeout: BACK };
  const now = (await fetch(studio.url)).headers.get("x-nox-studio");
  await expect.poll(() => servedBy(page), until).toBe(now);
  await expect(studio.layers()).toHaveCount(7, until);
  await expect(page.locator(".offline-notice")).toHaveCount(0, until);
  await expect(studio.node(1)).toBeVisible(until);
  await studio.loaded();
}

/** Looks again and again whether the window shows something of Studio. */
function watch(page: Page) {
  const blank: string[] = [];
  let looks = 0;
  let over = false;
  const done = (async () => {
    while (!over) {
      const seen = await page
        .evaluate(() => {
          if (document.readyState === "loading") return undefined;
          const root = document.getElementById("root");
          return root?.innerText.trim()
            ? ""
            : `${location.href} ${document.documentElement.outerHTML.slice(0, 300)}`;
        })
        // The page is about to be another one.
        .catch(() => undefined);
      if (seen !== undefined) looks++;
      if (seen) blank.push(seen);
      await pause(50);
    }
  })();
  return async () => {
    over = true;
    await done;
    expect(looks).toBeGreaterThan(20);
    expect(blank).toEqual([]);
  };
}

/** The same numbers for the same seed, so that a failure can be repeated. */
function numbers(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

test("the page stays while the server is away, and comes back with what was typed", async ({
  server,
  live,
  page,
}) => {
  test.setTimeout(180_000);
  const watched = watch(page);
  await live.selectLayer(1);
  await server.stop("SIGKILL");
  const notice = page.locator(".offline-notice");
  await expect(notice).toContainText("Waiting for Studio…");
  await live.field("gap").fill("27");
  await live.field("gap").press("Enter");
  await expect(notice).toContainText("1 change is not saved yet.");
  await pause(4000);
  await expect(notice).toBeVisible();
  await expect(live.node(1)).toBeVisible();
  await server.start().answers();
  await back(live);
  await expect
    .poll(() => readFileSync(live.file, "utf8"), { timeout: BACK })
    .toBe(board().replace("gap={8}", "gap={27}"));
  await watched();
});

type Restart = { signal: NodeJS.Signals; duringLoad?: boolean };
const kinds: Restart[] = [
  { signal: "SIGTERM" },
  { signal: "SIGKILL" },
  // The server that the page loads from is killed before the page is there.
  { signal: "SIGINT", duringLoad: true },
];
const restarts = LONG
  ? Array.from({ length: 10 }, (_, i) => kinds[i % kinds.length])
  : kinds;

test(`the page is never blank over ${restarts.length} restarts`, async ({
  server,
  live,
  page,
}) => {
  test.setTimeout(restarts.length * 90_000);
  const seed = Number(process.env.NOX_SEED ?? Date.now() % 1e6);
  const random = numbers(seed);
  const steps: string[] = [`NOX_SEED=${seed}`];
  const watched = watch(page);
  const away = async () => {
    const ms = Math.round(random() * (LONG ? 8000 : 3000));
    steps.push(`away ${ms} ms`);
    await pause(ms);
  };
  try {
    for (const { signal, duringLoad } of restarts) {
      steps.push(signal);
      await server.stop(signal);
      await away();
      if (duringLoad) {
        const loads = page.waitForEvent("framenavigated", {
          predicate: (frame) => frame === page.mainFrame(),
          timeout: BACK,
        });
        await server.start().answers();
        await loads;
        const ms = Math.round(random() * 1500);
        steps.push(`killed ${ms} ms into the load`);
        await pause(ms);
        await server.stop("SIGKILL");
        await away();
      }
      await server.start().answers();
      const from = Date.now();
      await back(live);
      steps.push(`back in ${Date.now() - from} ms`);
    }
    await watched();
    expect(live.read()).toBe(board());
  } finally {
    console.log(steps.join(", "));
  }
});
