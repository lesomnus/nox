import type { Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { board } from "./board";
import { expect, freePort, Studio, test as base } from "./studio";

/** How long Studio may take to be there again once the server answers, also on a busy machine. */
const BACK = 45_000;
const CYCLES = 10;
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
  live: async ({ server, page }, use, info) => {
    await page.goto(server.url());
    const [screen] = await page.evaluate(async () => [
      (await (await fetch("/__nox/screen")).json()).path as string,
    ]);
    const studio = new Studio(page, server.url(), resolve(screen));
    await back(studio);
    if (info.project.use.serviceWorkers !== "block")
      await page.evaluate(() => navigator.serviceWorker?.ready);
    await use(studio);
  },
});

/** Studio is there with its layers and frames, and connected. */
async function back(studio: Studio) {
  const { page } = studio;
  const until = { timeout: BACK };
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

for (const serviceWorkers of ["allow", "block"] as const)
  test.describe(`service workers: ${serviceWorkers}`, () => {
    test.use({ serviceWorkers });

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
      if (serviceWorkers === "allow") {
        // Somebody is impatient.
        await page.reload();
        const shell = page.locator("#boot");
        await expect(shell).toContainText("Waiting for Studio…");
        await expect(shell).toContainText("1 change is not saved yet.");
        await page.reload();
        await expect(shell).toContainText("1 change is not saved yet.");
      }
      await server.start().answers();
      await back(live);
      await expect
        .poll(() => readFileSync(live.file, "utf8"), { timeout: BACK })
        .toBe(board().replace("gap={8}", "gap={27}"));
      await watched();
    });
  });

test.describe("restarts", () => {
  test.use({ serviceWorkers: "allow" });

  test("the page is never blank, however often and whenever the server is restarted", async ({
    server,
    live,
    page,
  }) => {
    test.setTimeout(CYCLES * 60_000);
    const seed = Number(process.env.NOX_SEED ?? Date.now() % 1e6);
    const random = numbers(seed);
    const steps: string[] = [`NOX_SEED=${seed}`];
    const watched = watch(page);
    try {
      for (let i = 0; i < CYCLES; i++) {
        const signal = (["SIGKILL", "SIGTERM", "SIGINT"] as const)[
          i % 2 ? 0 : 1 + Math.floor(random() * 2)
        ];
        const away = Math.round(random() * 8000);
        await server.stop(signal);
        await pause(away);
        const started = server.start();
        // Every third one ends while it starts, or while the page loads from it.
        if (i % 3 === 1) {
          const up = Math.round(random() * 8000);
          steps.push(`${signal}, away ${away} ms, up ${up} ms`);
          await pause(up);
          continue;
        }
        await started.answers();
        const from = Date.now();
        await back(live);
        const took = Date.now() - from;
        steps.push(`${signal}, away ${away} ms, back in ${took} ms`);
        expect(took).toBeLessThan(BACK);
      }
      await watched();
      expect(live.read()).toBe(board());
    } finally {
      console.log(steps.join("\n"));
    }
  });
});
