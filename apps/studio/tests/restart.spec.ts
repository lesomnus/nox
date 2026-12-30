import { copyFileSync, rmSync } from "node:fs";
import { relative, resolve } from "node:path";
import { createServer } from "vite";
import { expect, profile, test } from "./studio";

test.describe.configure({ timeout: 180_000 });
// Nothing answers while the server is away, and the new one does not know the old session.
test.use({ logs: /ERR_CONNECTION|WebSocket|websocket|401/ });
const copy = "apps/studio/.screen-kept.tsx";
test.afterEach(() => rmSync(copy, { force: true }));

test("the open screen and the selection stay when the server starts again", async ({
  studio,
  page,
}) => {
  copyFileSync(studio.file, copy);
  const state = page.locator(".save-state");
  const open = async (path: string) => {
    await page.keyboard.press("Control+o");
    const find = page.getByRole("combobox", { name: "Find a file" });
    await find.fill(relative(".", path));
    await find.press("Enter");
  };
  await open(copy);
  await expect(state).toContainText("Saved to .screen-kept", {
    timeout: 20_000,
  });
  await studio.loaded();
  await studio.selectLayer(3);
  await page.reload();
  await expect(state).toContainText("Saved to .screen-kept", {
    timeout: 20_000,
  });

  // The same command on the same port, as somebody does in the terminal.
  const port = Number(new URL(studio.url).port);
  await studio.stop();
  await expect(page.locator(".offline-notice")).toBeVisible();
  const again = await createServer({
    configFile: resolve("apps/studio/vite.config.ts"),
    logLevel: "warn",
    server: { port, strictPort: true },
  });
  try {
    await again.listen();
    await expect(page.locator(".offline-notice")).toHaveCount(0, {
      timeout: 40_000,
    });
    await expect(state).toContainText("Saved to .screen-kept", {
      timeout: 40_000,
    });
    await studio.loaded();
    await expect(studio.layers().nth(3)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // A window that comes later starts with the same one, and then each goes its own way.
    const other = await studio.another();
    await expect(other.page.locator(".save-state")).toContainText(
      ".screen-kept",
    );
    await open(studio.file);
    await expect(state).toContainText("Saved to profile.tsx", {
      timeout: 20_000,
    });
    await expect(other.page.locator(".save-state")).toContainText(
      ".screen-kept",
    );
    await other.page.context().close();
    expect(studio.read()).toBe(profile);
  } finally {
    await again.close();
  }
});
