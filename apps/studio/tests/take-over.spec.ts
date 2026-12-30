import type { Locator, Page } from "@playwright/test";
import { expect, Studio, test } from "./studio";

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

const parts = (page: Page) => {
  const box = page.getByRole("region", { name: "Ask the assistant" });
  const banner = page.locator(".holder-banner");
  const named = (name: string) =>
    banner.getByRole("button", { name, exact: true });
  return {
    box,
    banner,
    field: page.getByRole("textbox", { name: "Ask about the selection" }),
    takeOver: named("Take over this draft"),
    discard: named("Discard…"),
    save: named("Save"),
  };
};
async function polish(studio: Studio) {
  const { page } = studio;
  const { box, field } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+k");
  await field.fill("Polish this card");
  await field.press("Enter");
  await expect(box.getByRole("button", { name: "Save" })).toBeVisible({
    timeout: 20_000,
  });
}

test("a draft of a window that was closed is taken over in another one", async ({
  studio,
  page,
}) => {
  const asked = await studio.another();
  await polish(asked);
  const { banner, takeOver, discard, save, box } = parts(page);
  await expect(banner).toContainText("wait for review. View only.");
  await expect(discard).toBeVisible();
  await expect(takeOver).toHaveCount(0);
  await asked.page.close();

  await expect(banner).toContainText("its window is closed");
  // The buttons are on the line of the text.
  const middle = async (of: Locator) => {
    const { y, height } = (await of.boundingBox())!;
    return y + height / 2;
  };
  await expect(takeOver).toBeVisible();
  const text = banner.getByText("its window is closed");
  expect(
    Math.abs((await middle(takeOver)) - (await middle(text))),
  ).toBeLessThan(2);
  await takeOver.click();
  await expect(save).toBeVisible();
  // It is a draft of this window now, with everything that means.
  await studio.selectLayer(2);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+d");
  await expect(banner).toContainText("1 edit by you");
  await page.keyboard.press("Control+z");
  await expect(banner).not.toContainText("1 edit by you");
  await page.keyboard.press("Control+k");
  await expect(box.getByRole("button", { name: "Discard" })).toBeVisible();
  await box.getByRole("button", { name: "Save" }).click();
  await expect.poll(studio.read).toBe(polished);
});

test("a new tab offers the draft of the tab that was closed", async ({
  studio,
  page,
}) => {
  await polish(studio);
  const next = await page.context().newPage();
  await page.close();
  await next.goto(studio.url);
  const tab = new Studio(next, studio.url, studio.file);
  await expect(tab.layers().first()).toBeVisible({ timeout: 20_000 });
  const { takeOver, box, banner, save } = parts(next);
  await expect(takeOver).toBeVisible();
  // The box offers the same, and nothing that would be refused.
  await tab.selectLayer(0);
  await next.keyboard.press("Control+k");
  await expect(
    box.getByRole("button", { name: "Take over this draft" }),
  ).toBeVisible();
  await expect(box.getByRole("button", { name: "Save" })).toHaveCount(0);
  await next.keyboard.press("Escape");
  await expect(banner).toBeVisible();
  await takeOver.click();
  await expect(save).toBeVisible();
  await save.click();
  await expect.poll(tab.read).toBe(polished);
});

test("a draft can be discarded from any window, after a question", async ({
  studio,
  page,
}) => {
  const asked = await studio.another();
  await polish(asked);
  const { banner, discard } = parts(page);
  await discard.click();
  await expect(banner.getByRole("alert")).toHaveText(
    "Discard it for everybody?",
  );
  await banner.getByRole("button", { name: "Keep it" }).click();
  await expect(discard).toBeVisible();
  await discard.click();
  await banner.getByRole("button", { name: "Discard the draft" }).click();
  await expect(banner).toHaveCount(0);
  await studio.saved(source);
  await expect(
    asked.page.getByText("Another window discarded the draft"),
  ).toBeVisible();
  await asked.saved(source);
  await studio.selectLayer(1);
  await studio.field("gap").fill("30");
  await studio.field("gap").press("Enter");
  await studio.saved(source.replace("gap={12}", "gap={30}"));
});

test("a window that loads again keeps its draft", async ({ studio }) => {
  const asked = await studio.another();
  await polish(asked);
  await asked.page.reload();
  const own = parts(asked.page);
  await expect(own.save).toBeVisible({ timeout: 20_000 });
  await expect(own.takeOver).toHaveCount(0);
  await expect(parts(studio.page).banner).toContainText("View only.");
  await expect(parts(studio.page).takeOver).toHaveCount(0);
  await own.save.click();
  await expect.poll(studio.read).toBe(polished);
});
