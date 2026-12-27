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

test("a thought is one line until somebody wants to read it", async ({
  studio,
  page,
}) => {
  const log = await replay(studio, "looks-off");
  const thoughts = log.getByRole("button", { name: /^I'll make the edit/ });
  await expect(thoughts).toHaveCount(1);
  const { height } = (await thoughts.boundingBox())!;
  expect(height).toBeLessThan(28);
  await expect(log).not.toContainText("The plan is to adjust");
  await expect(log).not.toContainText("Finished the task");
  await shoot(page, "thoughts");
  await thoughts.click();
  await expect(log).toContainText("The plan is to adjust");
});

test("the draft is there while the agent still sums it up", async ({
  studio,
  page,
}) => {
  process.env.NOX_STUDIO_SCRIPTED_PACE = "90000";
  try {
    await studio.selectLayer(0);
    await page.keyboard.press("Control+k");
    const box = page.getByRole("region", { name: "Ask the assistant" });
    const field = page.getByRole("textbox", {
      name: "Ask about the selection",
    });
    await field.fill("Think it over");
    await field.press("Enter");
    const log = page.getByRole("log", { name: "Conversation" });
    await expect(box.getByRole("status")).toHaveText("The draft is ready");
    await box.getByRole("button", { name: "Open the conversation" }).click();
    await expect(
      log.getByRole("region", { name: "Changes in this draft" }),
    ).toBeVisible();
    await expect(log).not.toContainText("Thinking…");
    await shoot(page, "handed-in");
  } finally {
    delete process.env.NOX_STUDIO_SCRIPTED_PACE;
  }
});

test("the box says the first sentence, and the rest on request", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await page.keyboard.press("Control+k");
  const box = page.getByRole("region", { name: "Ask the assistant" });
  const field = page.getByRole("textbox", { name: "Ask about the selection" });
  await field.fill("Think it over");
  await field.press("Enter");
  await expect(box).toContainText("ready for you to review.");
  await expect(box.getByRole("button", { name: "Save" })).toBeVisible();
  await expect(box).not.toContainText("The rest is as it was");
  await shoot(page, "first-sentence");
  await box.getByRole("button", { name: "more", exact: true }).click();
  await expect(box.getByRole("columnheader")).toHaveText([
    "Property",
    "Before",
    "Now",
  ]);
  await expect(box.locator("ol > li > ul > li")).toHaveCount(2);
  await shoot(page, "whole-answer");
  await box.getByRole("button", { name: "less", exact: true }).click();
  await expect(box.getByRole("table")).toHaveCount(0);
});

test("a table in an answer is a table", async ({ studio, page }) => {
  const log = await replay(studio, "table");
  const table = log.getByRole("table");
  await expect(table.getByRole("row")).toHaveCount(4);
  await expect(table.getByRole("row").nth(1)).toHaveText(
    "Typography reviewTuesday",
  );
  await expect(log).not.toContainText("---");
  await table.scrollIntoViewIfNeeded();
  await shoot(page, "table");
});
