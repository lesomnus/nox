import { alpha, board } from "./board";
import { rmSync } from "node:fs";
import { expect, test } from "./studio";

// Requests fail while a server is away.
test.use({ source: board(), logs: /__nox\/|ERR_|websocket|WebSocket/ });

test("a deleted file is reported until it is back", async ({
  studio,
  page,
}) => {
  rmSync(studio.file);
  const notice = page.locator(".problem-notice");
  await expect(notice).toContainText("profile.tsx was deleted", {
    timeout: 15_000,
  });
  await expect(page.locator(".save-state")).toHaveText(
    "profile.tsx was deleted",
  );
  await expect(studio.node(3)).toHaveText("Beta");
  studio.write(board());
  await expect(notice).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(".save-state")).toContainText("Saved to");
});

test("a server that crashes twice can be started again", async ({
  studio,
  page,
}) => {
  test.setTimeout(90_000);
  type Running = Map<
    string,
    { server: Promise<{ pid: number; status: string }> }
  >;
  const servers = (globalThis as Record<symbol, unknown>)[
    Symbol.for("nox-studio-edit-servers")
  ] as Running;
  const server = await [...servers.values()].at(-1)!.server;
  const state = page.locator(".save-state");
  process.kill(server.pid, "SIGKILL");
  await expect(page.locator("p[role=status]")).toContainText(
    "The edit server restarted.",
    { timeout: 20_000 },
  );
  await expect(state).toContainText("Saved to", { timeout: 20_000 });

  await expect.poll(() => server.status).toBe("running");
  process.kill(server.pid, "SIGKILL");
  const notice = page.getByRole("alert");
  await expect(notice).toContainText("The edit server stopped", {
    timeout: 20_000,
  });
  await page.getByRole("button", { name: "Start it again" }).click();
  await expect(notice).toHaveCount(0, { timeout: 20_000 });
  await expect(state).toContainText("Saved to", { timeout: 20_000 });
  await studio.selectLayer(3);
  await page.keyboard.press("Delete");
  await expect.poll(studio.read, { timeout: 15_000 }).not.toContain("Beta");
});

test("a refusal stays until the file has what was refused", async ({
  studio,
  page,
}) => {
  let refuse = true;
  await page.route("**/__nox/server/v1/rpc", async (route) => {
    const { op, requestId } = route.request().postDataJSON();
    if (!refuse || op !== "task.run") return route.continue();
    refuse = false;
    await route.fulfill({
      json: {
        ok: false,
        requestId,
        epoch: "test",
        seq: 0,
        error: { code: "edit_rejected", message: "Not today." },
      },
    });
  });
  await studio.selectLayer(3);
  await page.keyboard.press("Delete");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Not today.");
  // The layer is still there after a save of something else, by whomever.
  const later = board().replace("Gamma", "Later");
  studio.write(later);
  await expect(studio.node(4)).toHaveText("Later");
  await studio.selectLayer(4);
  await page.keyboard.press("Delete");
  await expect.poll(studio.read).not.toContain("Later");
  await expect(alert).toContainText("Not today.");
  // Now it is gone, and nobody has to do it again.
  studio.write(board(alpha));
  await expect(alert).toHaveCount(0);
});

test.describe("while the development server is away", () => {
  test.use({ agent: "scripted" });

  test("the canvas, the toolbar and the assistant say so", async ({
    studio,
    page,
  }) => {
    await studio.button("Assistant").click();
    const request = page.getByRole("textbox", { name: "Request" });
    await request.fill("Add a follow button");
    await studio.stop();
    const notice = page.locator(".offline-notice");
    await expect(notice).toContainText("Studio is disconnected");
    await expect(page.locator(".editor-badge")).toHaveText("Disconnected");
    await expect(page.locator(".holder-banner")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Assistant" })).toContainText(
      "Studio is disconnected",
    );
    await expect(studio.button("Send")).toBeDisabled();
    await expect(request).toHaveValue("Add a follow button");
  });
});

test("a page that still loads shows a shell, and why it cannot load", async ({
  studio,
  page,
}) => {
  const script = "**/__nox/page/assets/main-*.js";
  let go = () => {};
  const wait = new Promise<void>((resolve) => (go = resolve));
  await page.route(script, async (route) => {
    await wait;
    await route.continue();
  });
  await page.goto(studio.url, { waitUntil: "commit" });
  const shell = page.locator("#boot");
  await expect(shell).toContainText("Starting Studio…");
  await expect(shell).toHaveCSS("background-color", "rgb(44, 44, 44)");
  go();
  await studio.loaded();
  await expect(shell).toHaveCount(0);
  await page.unroute(script);
  await page.route(script, (route) => route.abort());
  await page.goto(studio.url);
  await expect(shell).toContainText("Studio could not load");
  await page.unroute(script);
  await studio.loaded();
  await expect(studio.layers().first()).toBeVisible({ timeout: 40_000 });
  await expect(shell).toHaveCount(0);
});
