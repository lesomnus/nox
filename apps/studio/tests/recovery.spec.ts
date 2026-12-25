import { board } from "./board";
import { rmSync } from "node:fs";
import { expect, test } from "./studio";

test.use({ source: board() });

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
    "The undo history was lost",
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

test("a refusal goes away with the next save", async ({ studio, page }) => {
  let refuse = true;
  await page.route("**/__nox/server/v1/rpc", async (route) => {
    const { op, requestId } = route.request().postDataJSON();
    if (!refuse || op !== "task.batch") return route.continue();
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
  await page.waitForTimeout(1200);
  studio.write(board().replace("Gamma", "Later"));
  await expect(studio.node(4)).toHaveText("Later");
  await expect(alert).toHaveCount(0);
});
