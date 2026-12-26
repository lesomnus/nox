import { resolve } from "node:path";
import { createServer } from "vite";
import { board } from "./board";
import { expect, test, type Studio } from "./studio";

// Requests fail while a server is away.
test.use({
  source: board(),
  logs: /__nox\/|ERR_|websocket|WebSocket|502|500/,
});
test.describe.configure({ timeout: 180_000 });

const type = async (studio: Studio, text: string) => {
  await studio.field("gap").fill(text);
  await studio.field("gap").press("Enter");
};
async function restart(studio: Studio) {
  const server = await createServer({
    configFile: resolve("apps/studio/vite.config.ts"),
    logLevel: "warn",
    server: { port: Number(new URL(studio.url).port), strictPort: true },
  });
  await server.listen();
  return server;
}

test("a value that was typed while the dev server was away is saved later", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  await studio.stop();
  await expect(page.locator(".offline-notice")).toBeVisible();
  await type(studio, "27");
  await page.waitForTimeout(4000);
  const again = await restart(studio);
  try {
    await expect
      .poll(studio.read, { timeout: 40_000 })
      .toBe(board().replace("gap={8}", "gap={27}"));
    await expect(studio.node(1)).toHaveCSS("row-gap", "27px", {
      timeout: 40_000,
    });
  } finally {
    await page.goto("about:blank");
    await again.close();
  }
});

test("a value for a file that changed meanwhile is not lost without a word", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  await studio.stop();
  await expect(page.locator(".offline-notice")).toBeVisible();
  await type(studio, "27");
  const other = board().replace("Alpha", "Omega");
  studio.write(other);
  const again = await restart(studio);
  try {
    // Studio may connect again by itself, or the page loads again first. Both say this.
    await expect(page.getByRole("alert")).toContainText(
      "Check whether the change is there",
      { timeout: 40_000 },
    );
    expect(studio.read()).toBe(other);
  } finally {
    await page.goto("about:blank");
    await again.close();
  }
});

test("a value that was typed while the edit server was away is saved later", async ({
  studio,
  page,
}) => {
  type Running = Map<
    string,
    { server: Promise<{ pid: number; status: string }> }
  >;
  const servers = (globalThis as Record<symbol, unknown>)[
    Symbol.for("nox-studio-edit-servers")
  ] as Running;
  const server = await [...servers.values()].at(-1)!.server;
  await studio.selectLayer(1);
  const end = async () => {
    const { pid } = server;
    process.kill(pid, "SIGKILL");
    await expect
      .poll(() => server.pid !== pid || server.status !== "running")
      .toBe(true);
  };
  await end();
  await type(studio, "27");
  await expect
    .poll(studio.read, { timeout: 30_000 })
    .toBe(board().replace("gap={8}", "gap={27}"));

  // The second time it stays away until somebody starts it.
  await expect.poll(() => server.status).toBe("running");
  await end();
  await type(studio, "29");
  const start = page.getByRole("button", { name: "Start it again" });
  await expect(start).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(3000);
  await start.click();
  await expect
    .poll(studio.read, { timeout: 30_000 })
    .toBe(board().replace("gap={8}", "gap={29}"));
});
