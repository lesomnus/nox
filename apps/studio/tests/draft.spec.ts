import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { createServer } from "vite";
import { expect, test } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack gap={16} padding={24} width={400}>
      <Stack direction="row" gap={12}>
        <Text>Lin Park</Text>
        <Text variant="muted">Designer</Text>
      </Stack>
      <Text>One line too many</Text>
    </Stack>
  );
}
`;
/** The scripted agent changes a gap, adds a line and removes the last text. */
const polished = source
  .replace("gap={16}", "gap={20}")
  .replace("{ Stack, Text }", "{ Stack, Text, Divider }")
  .replace(
    "      </Stack>\n      <Text>One line too many</Text>",
    "      </Stack>\n      <Divider />",
  );
test.use({ source, agent: "scripted" });

const parts = (page: Page) => ({
  field: page.getByRole("textbox", { name: "Ask about the selection" }),
  accept: page
    .getByRole("region", { name: "Ask the assistant" })
    .getByRole("button", { name: "Accept" }),
  banner: page.locator(".holder-banner"),
  lost: page.getByRole("region", { name: "Lost draft" }),
  notice: page.locator(".status-bar"),
});
/** A draft of the agent with a text that the person duplicated in it. */
async function draftWithEdits(
  page: Page,
  studio: { selectLayer(index: number): Promise<unknown> },
) {
  const { field, accept } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+k");
  await field.fill("Polish this card");
  await field.press("Enter");
  await expect(accept).toBeVisible({ timeout: 20_000 });
  const card = page.getByRole("region", { name: "Ask the assistant" });
  await expect(card).not.toContainText("Includes");
  await studio.selectLayer(2);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+d");
  await expect(card).toContainText("Includes 1 edit by you");
}
const twice = (text: string) =>
  text.replace(
    "        <Text>Lin Park</Text>\n",
    "        <Text>Lin Park</Text>\n        <Text>Lin Park</Text>\n",
  );

test("a draft moves on to the version that something else saves", async ({
  studio,
  page,
}) => {
  const { accept } = parts(page);
  await draftWithEdits(page, studio);
  const later = (text: string) =>
    text.replace("Designer", "Engineer") + "\n// formatted\n";
  studio.write(later(source));
  const box = page.getByRole("region", { name: "Ask the assistant" });
  await expect(box).toContainText("On the version saved outside");
  await expect(box).toContainText("Includes 1 edit by you");
  await expect(page.getByText("Your draft is on top of")).toBeVisible();
  const art = studio.screen();
  await expect(art.getByText("Engineer")).toBeVisible();
  await expect(art.getByText("Lin Park")).toHaveCount(2);
  await accept.click();
  await expect.poll(studio.read).toBe(later(twice(polished)));
});

test("a draft that does not fit any more says so and can be brought back", async ({
  studio,
  page,
}) => {
  const { lost, accept } = parts(page);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await draftWithEdits(page, studio);
  // The agent changed this property as well.
  const newer = source.replace("gap={16}", "gap={4}");
  studio.write(newer);
  await expect(lost).toContainText(
    "The draft of profile.tsx is not in the file",
  );
  expect(studio.read()).toBe(newer);

  await lost.getByRole("button", { name: "Show changes" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("gap={20}");
  await expect(dialog).toContainText("Divider");
  await dialog.getByRole("button", { name: "Close changes" }).click();
  await lost.getByRole("button", { name: "Copy changes" }).click();
  const patch = () => page.evaluate(() => navigator.clipboard.readText());
  await expect.poll(patch).toContain("+    <Stack gap={20} padding={24}");

  await lost.getByRole("button", { name: "Apply what still fits" }).click();
  await expect(lost).toHaveCount(0);
  await expect(
    page.getByText("The draft is back without 1 change"),
  ).toBeVisible();
  await expect(studio.screen().getByText("Lin Park")).toHaveCount(2);
  expect(studio.read()).toBe(newer);
  await accept.click();
  await expect
    .poll(studio.read)
    .toBe(twice(polished).replace("gap={20}", "gap={4}"));
});

test.describe("after a restart", () => {
  test.describe.configure({ timeout: 180_000 });
  test.use({ logs: /net::ERR_|WebSocket|websocket|401|Failed to reload/ });

  test("a finished draft with edits by hand is still there", async ({
    studio,
    page,
  }) => {
    await draftWithEdits(page, studio);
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
      // Vite loads the page anew, and the box is closed then.
      const { field, accept, banner } = parts(page);
      await expect(banner).toContainText(
        "Draft in profile.tsx · 1 edit by you",
        {
          timeout: 40_000,
        },
      );
      await expect(studio.screen().getByText("Lin Park")).toHaveCount(2);
      expect(studio.read()).toBe(source);
      // The agent goes on with it, in a session of its own.
      await studio.selectLayer(0);
      await page.keyboard.press("Control+k");
      const box = page.getByRole("region", { name: "Ask the assistant" });
      await expect(box).toContainText("Includes 1 edit by you");
      await field.fill("make the gap larger");
      await field.press("Enter");
      await expect(accept).toBeVisible({ timeout: 20_000 });
      await accept.click();
      await expect
        .poll(studio.read)
        .toBe(twice(polished).replace("gap={20}", "gap={28}"));
    } finally {
      await again.close();
    }
  });
});
