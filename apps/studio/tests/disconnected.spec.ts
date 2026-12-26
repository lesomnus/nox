import { resolve } from "node:path";
import { createServer } from "vite";
import { board, line } from "./board";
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

/** The process of the edit server, and a way to end it. */
async function editServer() {
  type Running = Map<
    string,
    { server: Promise<{ pid: number; status: string }> }
  >;
  const servers = (globalThis as Record<symbol, unknown>)[
    Symbol.for("nox-studio-edit-servers")
  ] as Running;
  const server = await [...servers.values()].at(-1)!.server;
  const end = async () => {
    const { pid } = server;
    process.kill(pid, "SIGKILL");
    await expect
      .poll(() => server.pid !== pid || server.status !== "running")
      .toBe(true);
  };
  return { server, end };
}

test("a value that was typed while the edit server was away is saved later", async ({
  studio,
  page,
}) => {
  const { server, end } = await editServer();
  await studio.selectLayer(1);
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

/** Every key that changes more than a value, pressed on the canvas and in Layers. */
async function pressEverything(studio: Studio) {
  const { page } = studio;
  await studio.selectLayer(3);
  await page.locator(".viewport").focus();
  for (const key of [
    "Control+d",
    "Control+d",
    "Control+d",
    "Shift+A",
    "ArrowDown",
    "Control+x",
    "Control+g",
    "Control+z",
    "Delete",
  ])
    await page.keyboard.press(key);
  await studio.layers().nth(3).click();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Delete");
  await expect(studio.layers()).toHaveCount(7);
}

test("only values are taken while Studio is disconnected, and each arrives once", async ({
  studio,
  page,
}) => {
  await studio.stop();
  const notice = page.locator(".offline-notice");
  await expect(notice).toContainText("Everything else has to wait");
  await pressEverything(studio);
  await expect(page.locator(".studio-status")).toContainText(
    "Studio is disconnected, so nothing was changed.",
  );
  await expect(notice).not.toContainText("not saved yet");

  await studio.selectLayer(1);
  await type(studio, "27");
  await expect(notice).toContainText("1 change is not saved yet.");
  await type(studio, "28");
  await studio.selectLayer(0);
  await type(studio, "31");
  await expect(notice).toContainText("3 changes are not saved yet.");
  await expect(page.locator(".save-state")).toContainText("3 changes wait");
  const after = board()
    .replace("gap={8}", "gap={28}")
    .replace("gap={20}", "gap={31}");
  const again = await restart(studio);
  try {
    await expect.poll(studio.read, { timeout: 40_000 }).toBe(after);
    await studio.saved(after);
    await expect(page.getByRole("alert")).toHaveCount(0);
    // The page can load again after it saved some, and must not do anything twice.
    await page.waitForTimeout(3000);
    expect(studio.read()).toBe(after);
    expect(after).toContain(line("Beta") + line("Gamma"));
    await expect(studio.layers()).toHaveCount(7);
  } finally {
    await page.goto("about:blank");
    await again.close();
  }
});

test("the keys work again once Studio is connected", async ({
  studio,
  page,
}) => {
  await page.route("**/__nox/**", (route) => route.abort());
  await studio.selectLayer(3);
  await studio.stop();
  await expect(page.locator(".offline-notice")).toBeVisible();
  await page.keyboard.press("Delete");
  await page.unroute("**/__nox/**");
  const again = await restart(studio);
  try {
    await expect(page.locator(".save-state")).toContainText("Saved to", {
      timeout: 40_000,
    });
    await expect(page.locator(".offline-notice")).toHaveCount(0);
    await studio.loaded();
    expect(studio.read()).toBe(board());
    await studio.selectLayer(3);
    await page.locator(".viewport").focus();
    await page.keyboard.press("Delete");
    await expect.poll(studio.read).toBe(board().replace(line("Beta"), ""));
  } finally {
    await page.goto("about:blank");
    await again.close();
  }
});

test("a refusal after a disconnection is there until somebody has read it", async ({
  studio,
  page,
}) => {
  const { server, end } = await editServer();
  await studio.selectLayer(1);
  await end();
  await expect.poll(() => server.status).toBe("running");
  await end();
  const start = page.getByRole("button", { name: "Start it again" });
  await expect(start).toBeVisible({ timeout: 20_000 });
  await type(studio, "27");
  const other = board().replace("Alpha", "Omega");
  studio.write(other);
  await start.click();
  const alert = page.getByRole("alert");
  const told = "Check whether the change is there";
  await expect(alert).toContainText(told, { timeout: 40_000 });
  // The dev server does this on its own when it was away as well.
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await studio.loaded();
    await expect(alert).toContainText(told);
  }
  expect(studio.read()).toBe(other);
  await alert.getByRole("button", { name: "Dismiss" }).click();
  await expect(alert).toHaveCount(0);
  await page.reload();
  await studio.loaded();
  await expect(page.locator(".save-state")).toContainText("Saved to");
  await expect(alert).toHaveCount(0);
});

test("a key that comes while the connection is lost for a moment is not dropped", async ({
  studio,
  page,
}) => {
  let cut = () => {};
  await page.routeWebSocket(/\/v1\/events$/, (socket) => {
    const server = socket.connectToServer();
    cut = () => void Promise.all([socket.close(), server.close()]);
  });
  await page.reload();
  await studio.loaded();
  await studio.selectLayer(3);
  await page.locator(".viewport").focus();
  const state = page.locator(".save-state");
  await expect(state).toContainText("Saved to");
  for (const [key, text] of [
    ["Delete", board().replace(line("Beta"), "")],
    ["Control+z", board()],
  ] as const) {
    // In the page, because the connection can be back before the test hears that it was lost.
    await page.evaluate(() => {
      const lost = new MutationObserver(() => {
        const text = document.querySelector(".save-state")?.textContent;
        if (!text?.startsWith("Reconnecting")) return;
        lost.disconnect();
        document.documentElement.dataset.lost = "";
      });
      lost.observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
      });
    });
    cut();
    await page.waitForSelector("html[data-lost]");
    await page.keyboard.press(key);
    await studio.saved(text);
    await page.evaluate(() => delete document.documentElement.dataset.lost);
  }
});
