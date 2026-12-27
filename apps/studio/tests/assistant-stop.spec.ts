import { shoot } from "./replay";
import { expect, test } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack gap={16} padding={24} width={400}>
      <Text>Lin Park</Text>
    </Stack>
  );
}
`;
test.use({ source, agent: "scripted" });

test("Stop shows at once, also while a picture is on its way", async ({
  studio,
  page,
}) => {
  // The picture is never done, and the answer to the click takes until the test lets it go.
  const pictures: string[] = [];
  await page.route("**/__nox/screen/draft?*", (route) => {
    pictures.push(route.request().url());
  });
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/__nox/agent/chats/*/cancel", async (route) => {
    await held;
    await route.continue();
  });
  await studio.selectLayer(0);
  await page.keyboard.press("Control+j");
  const input = page.getByRole("textbox", { name: "Request" });
  await input.fill("Take a screenshot");
  await input.press("Enter");
  await expect.poll(() => pictures.length).toBe(1);

  const form = page.getByRole("form", { name: "Continue the conversation" });
  await form.getByRole("button", { name: "Stop" }).click();
  const stopping = page.getByRole("button", { name: "Stopping…" });
  await expect(stopping).toHaveCount(2);
  for (const button of await stopping.all())
    await expect(button).toBeDisabled();
  const log = page.getByRole("log", { name: "Conversation" });
  await expect(log.getByRole("status")).toHaveText("Stopping…");
  await shoot(page, "stopping");
  answer();
  await expect(log).toContainText("Stopped. Nothing was changed.");
  await expect(stopping).toHaveCount(0);
  await studio.saved(source);
});
