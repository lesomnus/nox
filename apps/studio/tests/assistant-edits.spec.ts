import type { Page } from "@playwright/test";
import { expect, test, type Studio } from "./studio";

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

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const bar = (page: Page) =>
  page.getByRole("group", { name: "Draft on the canvas" });
const badge = (page: Page) => page.locator(".editor-badge");
/** Asks for something and waits for the finished draft. */
async function draft(page: Page, prompt: string) {
  const input = page.getByRole("textbox", { name: "Request" });
  if (!(await input.isVisible())) await page.keyboard.press("Control+j");
  await input.fill(prompt);
  await input.press("Enter");
  await expect(badge(page)).toHaveText("Editing a draft");
  await page.getByRole("tab", { name: "Properties" }).click();
}
async function setPadding(studio: Studio, value: string) {
  await studio.selectLayer(0);
  const field = studio.field("padding");
  await field.fill(value);
  await field.press("Enter");
}

test("edits by hand go into a finished draft, and Save keeps all of it as one step", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await draft(page, "Make the gap larger");
  await expect(bar(page)).toContainText("Draft in profile.tsx");
  await expect(studio.node(0)).toHaveCSS("gap", "24px");

  // With a field, with a key and with text on the canvas.
  await setPadding(studio, "30");
  await expect(studio.node(0)).toHaveCSS("padding-top", "30px");
  await expect(bar(page)).toContainText("1 edit by you");
  await studio.selectLayer(2);
  await page.locator(".viewport").focus();
  await page.keyboard.press("ArrowUp");
  await expect(studio.layers().nth(1)).toContainText("Designer");
  await expect(bar(page)).toContainText("2 edits by you");
  // The rows get the names of the new version. A click meanwhile follows the row that moves.
  await expect(studio.layers().nth(1)).toHaveAttribute("data-layer", "n1");
  await studio.selectLayer(2);
  await page.keyboard.press("Enter");
  await expect(page.locator(".text-editor")).toHaveValue("Lin Park");
  await page.keyboard.type("Kim Lee");
  // The text is still open. It is saved with the draft.
  await expect(page.locator(".text-editor")).toBeVisible();
  expect(studio.read()).toBe(source);
  await button(page, "Save").first().click();

  await studio.saved(`import { Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack gap={24} padding={30} width={400}>
      <Text variant="muted">Designer</Text>
      <Text>Kim Lee</Text>
    </Stack>
  );
}
`);
  await expect(bar(page)).toHaveCount(0);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+z");
  await studio.saved(source);
});

test("undo goes back to the draft of the assistant, and Discard to the file", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await draft(page, "Make the gap larger");
  await expect(button(page, "Undo")).toBeDisabled();
  await setPadding(studio, "30");
  await setPadding(studio, "36");
  await expect(studio.node(0)).toHaveCSS("padding-top", "36px");
  await expect(bar(page)).toContainText("2 edits by you");

  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+z");
  await expect(studio.node(0)).toHaveCSS("padding-top", "30px");
  await page.keyboard.press("Control+z");
  await expect(studio.node(0)).toHaveCSS("padding-top", "24px");
  await expect(studio.node(0)).toHaveCSS("gap", "24px");
  await expect(button(page, "Undo")).toBeDisabled();
  // Nothing of the person is left to undo. The draft itself stays.
  await page.keyboard.press("Control+z");
  await expect(page.locator(".studio-status")).toContainText(
    "Discard takes back the whole draft",
  );
  await expect(studio.node(0)).toHaveCSS("gap", "24px");
  await page.keyboard.press("Control+Shift+z");
  await expect(studio.node(0)).toHaveCSS("padding-top", "30px");
  await expect(bar(page)).toContainText("1 edit by you");

  await button(page, "Discard").first().click();
  await expect(bar(page)).toHaveCount(0);
  await expect(studio.node(0)).toHaveCSS("padding-top", "24px");
  await expect(studio.node(0)).toHaveCSS("gap", "16px");
  await studio.saved(source);
  await expect(button(page, "Undo")).toBeDisabled();
});

test("a drag in a draft is one step, and Escape takes it back", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await draft(page, "Make the gap larger");
  await studio.selectLayer(0);
  const box = await studio.box(studio.node(0));
  const edge = { x: box.x + box.width, y: box.y + box.height / 2 };
  const drag = async (by: number) => {
    await page.mouse.move(edge.x, edge.y);
    await page.mouse.down();
    await page.mouse.move(edge.x + by, edge.y, { steps: 6 });
  };
  await page.keyboard.down("Control");
  await drag(-40);
  await expect
    .poll(async () => (await studio.box(studio.node(0))).width)
    .toBeLessThan(box.width - 20);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect
    .poll(async () => (await studio.box(studio.node(0))).width)
    .toBeCloseTo(box.width, 0);
  await expect(bar(page)).not.toContainText("by you");

  await drag(-40);
  await page.waitForTimeout(400);
  await page.mouse.move(edge.x - 60, edge.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Control");
  await expect(bar(page)).toContainText("1 edit by you");
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+z");
  await expect
    .poll(async () => (await studio.box(studio.node(0))).width)
    .toBeCloseTo(box.width, 0);
  expect(studio.read()).toBe(source);
});

test("the assistant goes on with what was changed by hand", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await draft(page, "Make the gap larger");
  await setPadding(studio, "30");
  await expect(bar(page)).toContainText("1 edit by you");
  await page.getByRole("tab", { name: "Assistant" }).click();
  await draft(page, "Change the title to Kim Lee");
  await expect(studio.node(1)).toHaveText("Kim Lee");
  await button(page, "Save").first().click();
  await studio.saved(
    source
      .replace("gap={16} padding={24}", "gap={24} padding={30}")
      .replace("Lin Park", "Kim Lee"),
  );
});

test("the controls say why they are off while the assistant works or its code waits", async ({
  studio,
  page,
}) => {
  process.env.NOX_STUDIO_SCRIPTED_PACE = "2500";
  try {
    await studio.selectLayer(0);
    await page.keyboard.press("Control+j");
    const input = page.getByRole("textbox", { name: "Request" });
    await input.fill("Make this section more compact");
    await input.press("Enter");
    await expect(button(page, "Stop").first()).toBeVisible();
    await page.getByRole("tab", { name: "Properties" }).click();
    const why = page.getByRole("note");
    await expect(why).toContainText("You can edit when it is done, or stop it");
    await expect(studio.field("padding")).toBeDisabled();
    await expect(badge(page)).toHaveText("Editing a draft", {
      timeout: 20_000,
    });
    await expect(why).toHaveCount(0);
    await expect(studio.field("padding")).toBeEnabled();
    await button(page, "Discard").first().click();
    await expect(bar(page)).toHaveCount(0);

    await page.getByRole("tab", { name: "Assistant" }).click();
    await input.fill("Add a follow button");
    await input.press("Enter");
    await expect(button(page, "Run code")).toBeVisible();
    await expect(button(page, "Discard").first()).toBeVisible();
    await page.getByRole("tab", { name: "Properties" }).click();
    await expect(why).toContainText("Decide whether to run it");
    await button(page, "Review code").click();
    await button(page, "Run code").click();
    await page.getByRole("tab", { name: "Properties" }).click();
    await expect(studio.field("padding")).toBeEnabled();
  } finally {
    delete process.env.NOX_STUDIO_SCRIPTED_PACE;
  }
});
