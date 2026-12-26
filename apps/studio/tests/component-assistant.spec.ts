import type { Page } from "@playwright/test";
import { expect, test } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";

function Card() {
  return (
    <Stack gap={4}>
      <Text>Lin Park</Text>
      <Text>Designer</Text>
    </Stack>
  );
}

export default function Screen() {
  return (
    <Stack gap={20} padding={20}>
      <Text>Members</Text>
      <Card />
    </Stack>
  );
}
`;
test.use({ source, agent: "scripted" });

const permitted = (page: Page) =>
  page.getByRole("group", { name: "The agent may change" });
async function ask(page: Page, prompt: string) {
  const input = page.getByRole("textbox", { name: "Request" });
  await input.fill(prompt);
  await input.press("Enter");
  await expect(page.locator(".editor-badge")).toHaveText("Editing a draft");
}
const save = (page: Page) =>
  page
    .getByRole("group", { name: "Draft on the canvas" })
    .getByRole("button", { name: "Save", exact: true })
    .click();

test("the Assistant changes the screen, and the inside of a component where that is open", async ({
  studio,
  page,
}) => {
  await page.keyboard.press("Control+j");
  // The Stack of Card comes first in the file, and is not a part of the screen.
  await ask(page, "Make the gap larger");
  await save(page);
  const wider = source.replace("gap={20}", "gap={28}");
  await studio.saved(wider);

  await studio.click(studio.screen().getByText("Designer"));
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("navigation", { name: "Open component" }),
  ).toBeVisible();
  await studio.loaded();
  // Nothing is selected, and still only the open component may change.
  await expect(permitted(page)).toContainText("Card");
  await ask(page, "Make the gap larger");
  await save(page);
  await studio.saved(wider.replace("gap={4}", "gap={12}"));
});
