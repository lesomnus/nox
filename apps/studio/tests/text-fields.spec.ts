import type { Locator, Page } from "@playwright/test";
import { expect, test, type Studio } from "./studio";

const nox = (names: string, jsx: string) =>
  `import { Stack, ${names} } from "@lesomnus/nox";

export default function Screen() {
  return (
    <Stack padding={24} gap={24} width={420}>
${jsx}
    </Stack>
  );
}
`;
const editor = (page: Page) => page.locator("textarea.text-editor");
/** Double-clicks a text until its editor is there, first on the way into the elements around it. */
async function open(studio: Studio, text: Locator) {
  const { x, y, width, height } = await studio.box(text);
  // An element can be wider than its text, and an icon can be in front of it.
  await studio.page.mouse.dblclick(x + Math.min(width - 6, 30), y + height / 2);
}
/** Types over a text, and says what the file has then. */
async function retype(studio: Studio, text: Locator, was: string, to: string) {
  const { page } = studio;
  const before = studio.read();
  const from = await studio.box(text);
  await open(studio, text);
  await expect(editor(page)).toHaveValue(was);
  const over = (await editor(page).boundingBox())!;
  expect(Math.abs(over.y - from.y)).toBeLessThan(6);
  await page.keyboard.type(to);
  await page.keyboard.press("Enter");
  await expect(editor(page)).toHaveCount(0);
  return before;
}

test.describe("a double-click on a component with several texts", () => {
  const stat = `      <Stat label="Members" value="1,284" unit="people" delta="4%" description="since May" />`;
  const header = `      <PageHeader title="Orders" description="All of them" metadata="12 open" />`;
  const source = nox("PageHeader, Stat", `${stat}\n${header}`);
  test.use({ source });

  test("edits the one under the pointer", async ({ studio }) => {
    const screen = studio.screen();
    for (const [prop, text] of [
      ["value", "1,284"],
      ["label", "Members"],
      ["delta", "4%"],
      ["description", "since May"],
      ["title", "Orders"],
      ["description", "All of them"],
      ["metadata", "12 open"],
    ]) {
      // The number and its unit are in one element.
      const shown = screen
        .getByText(text === "1,284" ? /^1,284/ : text, { exact: true })
        .last();
      const before = await retype(studio, shown, text, "New 9");
      await expect
        .poll(() => studio.read().replace(/\s+/g, " "))
        .toBe(
          before
            .replace(`${prop}="${text}"`, `${prop}="New 9"`)
            .replace(/\s+/g, " "),
        );
      await studio.button("Undo").click();
      await studio.saved(before);
    }
  });
});

test.describe("texts of a component of the app", () => {
  const source = `import { Stack, Text } from "@lesomnus/nox";

function Note({ kind, text, more }: { kind: string; text: string; more: string }) {
  return (
    <Stack gap={8} padding={8} data-kind={kind}>
      <Text>{text}</Text>
      <Text>{more}</Text>
      <Text size="sm">{text}</Text>
      <Text>Fixed</Text>
    </Stack>
  );
}

export default function Screen() {
  return (
    <Stack padding={24} gap={24} width={360}>
      <Note kind="calm" text="Hey" more="There" />
      <Note kind="calm" text="Same" more="Same" />
    </Stack>
  );
}
`;
  test.use({ source });

  test("are edited where they are, each of the places that show one", async ({
    studio,
    page,
  }) => {
    const screen = studio.screen();
    await retype(studio, screen.getByText("There"), "There", "Here");
    await studio.saved(source.replace('"There"', '"Here"'));
    await studio.button("Undo").click();
    await studio.saved(source);
    // The editor is over the text that was double-clicked, and not over the first one.
    await retype(studio, screen.getByText("Hey").nth(1), "Hey", "Hello");
    await studio.saved(source.replace('"Hey"', '"Hello"'));
    await expect(screen.getByText("Hello")).toHaveCount(2);
    await studio.button("Undo").click();
    await studio.saved(source);

    // Enter begins with the first text, as it does for a component of Nox.
    await studio.layers().filter({ hasText: "Note" }).first().click();
    await page.locator(".viewport").focus();
    await page.keyboard.press("Enter");
    await expect(editor(page)).toHaveValue("Hey");
    await page.keyboard.press("Escape");
    expect(studio.read()).toBe(source);
  });

  test("are chosen by their names if nothing on the canvas tells which one it is", async ({
    studio,
    page,
  }) => {
    const screen = studio.screen();
    await open(studio, screen.getByText("Same").nth(1));
    await expect(
      page.getByRole("textbox", { name: "Text", exact: true }),
    ).toBeFocused();
    await expect(editor(page)).toHaveCount(0);
    expect(studio.read()).toBe(source);
  });
});
