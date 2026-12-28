import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test, type Studio } from "./studio";

// What somebody does while another window has the file. Two windows need a while to load.
test.describe.configure({ timeout: 180_000 });

const source = `import { Box, Stack, Switch, Text } from "@lesomnus/nox";

export default function Board() {
  return (
    <Stack gap={20} padding={20} width={400}>
      <Stack gap={8} align="start">
        <Text>Alpha</Text>
        <Text>Beta</Text>
      </Stack>
      <Box padding={16} background="surface">
        <Text>Delta</Text>
      </Box>
      <Switch label="City" checked={false} onChange={() => {}} />
    </Stack>
  );
}
`;
const second = `import { Text } from "@lesomnus/nox";

export default function Second() {
  return <Text>Other screen</Text>;
}
`;
test.use({ source });
// n1 is the inner Stack with n2 and n3, n4 the Box with n5.

const state = (page: Page) => page.locator(".save-state");
/** Another window that drags the edge of the Box, and has not let go. */
async function dragging(studio: Studio) {
  const other = await studio.another();
  await other.selectLayer(4);
  await other.dragBy(other.button("Resize right"), -30, 0);
  await expect(state(studio.page)).toContainText("Window 2 is");
  return other;
}
async function openSecond(studio: Studio) {
  const path = resolve(dirname(studio.file), "second.tsx");
  writeFileSync(path, second);
  await studio.page.keyboard.press("Control+o");
  const find = studio.page.getByRole("combobox", { name: "Find a file" });
  await find.fill(path.slice(resolve(".").length + 1));
  await find.press("Enter");
  await expect(studio.screen().getByText("Other screen")).toBeVisible();
  return path;
}
async function type(studio: Studio, value: string) {
  await studio.field("gap").click();
  await studio.page.keyboard.press("Control+a");
  await studio.page.keyboard.type(value);
}

test("a choice waits for another window, and shows that it does", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  const other = await dragging(studio);
  await studio.choose("align", "center");
  const field = page.locator(".field[data-waiting]");
  await expect(field).toHaveCount(1);
  await expect(field).toContainText("Waits");
  await expect(field).toContainText("center");
  await studio.choose("justify", "end");
  await expect(field).toHaveCount(2);
  expect(studio.read()).toBe(source);
  await other.page.mouse.up();
  await expect.poll(studio.read).toContain('align="center"');
  expect(studio.read()).toContain('justify="end"');
  expect(studio.read()).toMatch(/<Box [^>]*width=\{/);
  await expect(field).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  // Both were waiting together, so they are one step.
  await page.keyboard.press("Control+z");
  await expect.poll(studio.read).toContain('align="start"');
  expect(studio.read()).not.toContain("justify");
  await other.page.context().close();
});

test("a choice is dropped with a word if the other window goes on", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  const other = await dragging(studio);
  await studio.choose("align", "center");
  await expect(page.locator(".field[data-waiting]")).toHaveCount(1);
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Your change was not saved", {
    timeout: 10_000,
  });
  await expect(alert).toContainText("Set align on Stack");
  await expect(page.locator(".field[data-waiting]")).toHaveCount(0);
  // The focus was in the menu. The fields close once it is elsewhere.
  await studio.selectLayer(5);
  await expect(studio.field("width")).toBeDisabled();
  await other.page.mouse.up();
  await expect.poll(studio.read).toMatch(/<Box [^>]*width=\{/);
  expect(studio.read()).toContain('align="start"');
  await expect(studio.field("width")).toBeEnabled();
  // It is still to be done, until somebody does it.
  await expect(alert).toContainText("Set align on Stack");
  await studio.selectLayer(1);
  await studio.choose("align", "center");
  await expect.poll(studio.read).toContain('align="center"');
  await expect(alert).toHaveCount(0);
  await other.page.context().close();
});

test("a value that waits is saved to its file when another screen opens", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  await type(studio, "24");
  const other = await dragging(studio);
  await page.keyboard.press("Enter");
  await expect(page.locator(".studio-status > p[role=status]")).toContainText(
    "What you typed is saved then",
  );
  const path = await openSecond(studio);
  // The other window stays where it is, and drags on.
  await expect(page.locator(".studio-status > p[role=status]")).toContainText(
    "is saved when that is done",
  );
  expect(studio.read()).toBe(source);
  await other.page.mouse.up();
  await expect.poll(studio.read).toContain("gap={24}");
  expect(studio.read()).toMatch(/<Box [^>]*width=\{/);
  expect(readFileSync(path, "utf8")).toBe(second);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await other.page.context().close();
});

test.describe("while an agent has the file", () => {
  test.use({ agent: "scripted" });
  test("a value waits for the draft, also after another screen opened", async ({
    studio,
    page,
  }) => {
    const other = await studio.another();
    await studio.selectLayer(1);
    await type(studio, "24");
    await other.page.keyboard.press("Control+j");
    const request = other.page.getByRole("textbox", {
      name: "Request",
      exact: true,
    });
    await request.fill("Add a follow button");
    await request.press("Enter");
    await other.button("Run code").first().click();
    const review = other.page.getByRole("region", {
      name: "Ready for you to review",
    });
    await expect(review).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("Enter");
    const path = await openSecond(studio);
    await expect(page.locator(".studio-status > p[role=status]")).toContainText(
      "is saved when that is done",
    );
    expect(studio.read()).toBe(source);
    await other.page.getByRole("button", { name: "Discard" }).first().click();
    await expect.poll(studio.read).toBe(source.replace("{8}", "{24}"));
    expect(readFileSync(path, "utf8")).toBe(second);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await other.page.context().close();
  });
});

test("Delete and undo wait for another window as well", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  const other = await dragging(studio);
  await page.keyboard.press("Delete");
  // A second press is about the same element.
  await page.keyboard.press("Delete");
  await expect(page.locator(".studio-status > p[role=status]")).toContainText(
    "Your change is saved then",
  );
  expect(studio.read()).toBe(source);
  await other.page.mouse.up();
  await expect.poll(studio.read).not.toContain("Beta");
  expect(studio.read()).toContain("Alpha");
  expect(studio.read()).toMatch(/<Box [^>]*width=\{/);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect.poll(studio.read).toContain("Beta");
  await other.page.context().close();
});
