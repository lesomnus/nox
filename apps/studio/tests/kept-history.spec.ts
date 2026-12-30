import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createServer } from "vite";
import { expect, slowEvents, test, type Studio } from "./studio";

const css = `.card {
  padding: 8px;
}
`;
const source = `import { Stack, Text } from "@lesomnus/nox";
import styles from "./card.module.css";

export default function Page() {
  return (
    <Stack gap={8}>
      <Text>Alpha</Text>
      <section className={styles.card}>Card</section>
    </Stack>
  );
}
`;
test.use({
  source,
  files: { "card.module.css": css },
  // Requests fail while a server is away.
  logs: /__nox\/|ERR_|websocket|WebSocket|502|500/,
});
test.describe.configure({ timeout: 180_000 });

async function gap(studio: Studio, value: number) {
  await studio.selectLayer(0);
  await studio.field("gap").fill(String(value));
  await studio.field("gap").press("Enter");
  await expect.poll(studio.read).toContain(`gap={${value}}`);
  await expect(studio.node(0)).toHaveCSS("row-gap", `${value}px`);
}
const undo = (studio: Studio) => studio.page.keyboard.press("Control+z");
const notice = (studio: Studio) =>
  studio.page.getByRole("status", { name: "Undo and redo" });
async function restart(studio: Studio, meanwhile = () => {}) {
  const { page } = studio;
  // The frame has loaded the last version, which would fail without the server.
  await expect(page.locator(".save-state[data-behind]")).toHaveCount(0);
  await page.evaluate(() => void Object.assign(window, { before: true }));
  await studio.stop();
  await expect(studio.page.locator(".offline-notice")).toBeVisible();
  meanwhile();
  const server = await createServer({
    configFile: resolve("apps/studio/vite.config.ts"),
    logLevel: "warn",
    server: { port: Number(new URL(studio.url).port), strictPort: true },
  });
  await server.listen();
  // The page connects again, and a moment later Vite loads it anew. A key in between is lost.
  await page.waitForFunction(() => !("before" in window), undefined, {
    timeout: 40_000,
  });
  await expect(studio.layers()).toHaveCount(3, { timeout: 40_000 });
  await expect(studio.page.locator(".save-state")).toContainText("Saved to", {
    timeout: 40_000,
  });
  await studio.loaded();
  return server;
}

test("undo goes on after the server started again, also in a style sheet", async ({
  studio,
  page,
}) => {
  const sheet = resolve(dirname(studio.file), "card.module.css");
  await gap(studio, 12);
  await studio.layers().filter({ hasText: "section" }).first().click();
  const padding = page
    .getByRole("region", { name: "Style sheet" })
    .getByRole("textbox", { name: "padding of" });
  await padding.fill("16");
  await padding.press("Enter");
  await expect.poll(() => readFileSync(sheet, "utf8")).toContain("16px");
  await gap(studio, 20);
  const server = await restart(studio);
  try {
    await undo(studio);
    await expect.poll(studio.read).toContain("gap={12}");
    await undo(studio);
    await expect.poll(() => readFileSync(sheet, "utf8")).toBe(css);
    await undo(studio);
    await expect.poll(studio.read).toBe(source);
    await page.keyboard.press("Control+Shift+z");
    await expect.poll(studio.read).toContain("gap={12}");
  } finally {
    // Nothing may still load when the server ends.
    await page.goto("about:blank");
    await server.close();
  }
});

test("a step of a file that changed while no server ran is explained", async ({
  studio,
  page,
}) => {
  await gap(studio, 12);
  const outside = source.replace("Alpha", "Omega");
  const server = await restart(studio, () => studio.write(outside));
  try {
    await undo(studio);
    await expect(notice(studio)).toContainText("outside Studio");
    expect(studio.read()).toBe(outside);
  } finally {
    // Nothing may still load when the server ends.
    await page.goto("about:blank");
    await server.close();
  }
});

test("undo explains a save outside Studio that the page has not heard of yet", async ({
  studio,
  page,
}) => {
  await slowEvents(page, 1000);
  await page.reload();
  await expect(studio.layers()).toHaveCount(3);
  await gap(studio, 12);
  await expect(studio.button("Undo")).toBeEnabled();
  const outside = studio.read().replace("Alpha", "Omega");
  studio.write(outside);
  await undo(studio);
  await expect(notice(studio)).toContainText("outside Studio");
  expect(studio.read()).toBe(outside);
});

test("a reload still explains what a save outside Studio ended", async ({
  studio,
  page,
}) => {
  await gap(studio, 12);
  const outside = studio.read().replace("Alpha", "Omega");
  await studio.writeOutside(outside);
  await expect(studio.screen().getByText("Omega")).toBeVisible();
  await page.reload();
  await expect(studio.layers()).toHaveCount(3);
  await undo(studio);
  await expect(notice(studio)).toContainText("outside Studio");
  expect(studio.read()).toBe(outside);
});
