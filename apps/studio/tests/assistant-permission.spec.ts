import { replay, shoot } from "./replay";

import { expect, test } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack gap={16} padding={24} width={400}>
      <Text>Lin Park</Text>
      <Text variant="muted">Designer</Text>
    </Stack>
  );
}
`;
test.use({ source, agent: "scripted" });

const REQUEST = "Space them out and ask for a chart";
const WAITS = "Waiting for you to allow imports from charts";

test("a question for permission stays until it is answered, and stopping keeps the draft", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await page.keyboard.press("Control+k");
  const box = page.getByRole("region", { name: "Ask the assistant" });
  const field = page.getByRole("textbox", { name: "Ask about the selection" });
  await field.fill(REQUEST);
  await field.press("Enter");
  // The agent starts and does a whole step before it asks.
  await expect(box.getByRole("status")).toHaveText(WAITS, { timeout: 20_000 });
  await expect(box.locator(".elapsed")).toHaveText(/^\d+ s$/);
  await expect(box.getByRole("button", { name: "Allow" })).toBeVisible();
  // Only what the request does not have yet.
  await expect(box.locator(".scope-list li")).toHaveText([
    "Add imports from charts",
  ]);
  await expect(page.locator(".save-state")).toHaveText(
    "The agent waits for your permission",
  );

  // The same in the conversation, in one row whose reason is a click away.
  await box.getByRole("button", { name: "Open the conversation" }).click();
  const log = page.getByRole("log", { name: "Conversation" });
  const row = log.getByRole("button", { name: WAITS });
  await expect(row).toHaveCount(1);
  await row.click();
  await expect(log).toContainText("The chart comes from another module.");
  await shoot(page, "waits");

  // Long enough to be named, however fast the rest is.
  await page.waitForTimeout(1500);
  await box.getByRole("button", { name: "Stop" }).click();
  await expect(log).toContainText("Stopped before you answered.");
  await expect(log.locator(".usage")).toHaveText(
    / · (under 1|\d+) s, and \d+ s waiting for you$/,
  );
  await expect(
    page.getByRole("region", { name: "Ready for you to review" }),
  ).toBeVisible();
  await expect(box.getByRole("button", { name: "Allow" })).toHaveCount(0);
  await shoot(page, "stopped");
  expect(studio.read()).toBe(source);
  await box.getByRole("button", { name: "Save" }).click();
  await studio.saved(source.replace("gap={16}", "gap={20}"));
});

test("stopping from the banner keeps the draft as well", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await page.keyboard.press("Control+j");
  const input = page.getByRole("textbox", { name: "Request" });
  await input.fill(REQUEST);
  await input.press("Enter");
  const banner = page.locator(".holder-banner");
  await expect(banner).toContainText("waits for your permission");
  await banner.getByRole("button", { name: "Stop" }).click();
  await banner.getByRole("button", { name: "Save" }).click();
  await studio.saved(source.replace("gap={16}", "gap={20}"));
});

test("a question that was asked three times is one row", async ({
  studio,
  page,
}) => {
  const log = await replay(studio, "permission");
  await expect(log).toContainText("The price isn't bold yet");
  await expect(log.getByText(/^Asked for permission/)).toHaveCount(1);
  await shoot(page, "replay");
});
