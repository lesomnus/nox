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
  await expect(field).toContainText("Waiting for Window 2");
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

test("choices are one step, also if the drag they wait for goes on between them", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  const other = await dragging(studio);
  const width = () =>
    studio
      .screen()
      .getByText("Delta")
      .locator("..")
      .evaluate((box) => box.getBoundingClientRect().width);
  await studio.choose("align", "center");
  const before = await width();
  const { x, y } = (await other.button("Resize right").boundingBox())!;
  await other.page.mouse.move(x - 40, y);
  await expect.poll(width).toBeLessThan(before - 10);
  await studio.choose("justify", "end");
  await expect(page.locator(".field[data-waiting]")).toHaveCount(2);
  await other.page.mouse.up();
  await expect.poll(studio.read).toContain('align="center"');
  expect(studio.read()).toContain('justify="end"');
  await page.keyboard.press("Control+z");
  await expect.poll(studio.read).toContain('align="start"');
  expect(studio.read()).not.toContain("justify");
  await other.page.context().close();
});

test("a choice waits as long as it takes, unless it is cancelled", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  const other = await dragging(studio);
  await page.clock.install();
  await studio.choose("align", "center");
  await studio.choose("justify", "end");
  await expect(state(page)).toContainText("2 changes wait");
  await expect(page.locator(".editor-badge")).toHaveText("Window 2 is editing");
  await page.clock.fastForward("10:00");
  const field = page.locator(".field[data-waiting]");
  await expect(field).toHaveCount(2);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await studio.button("Cancel the change of Justify").click();
  await expect(field).toHaveCount(1);
  await expect(field).toContainText("center");
  await expect(state(page)).toContainText("1 change waits");
  // This window is only for viewing by now, so nothing new can be chosen.
  await expect(page.locator(".editor-badge")).toHaveText("View only");
  await studio.selectLayer(5);
  await expect(studio.field("width")).toBeDisabled();
  await page.keyboard.press("Control+d");
  await expect(page.locator(".studio-status > p[role=status]")).toContainText(
    "You can edit when that is done",
  );
  await expect(state(page)).toContainText("1 change waits");
  expect(studio.read()).toBe(source);
  await other.page.mouse.up();
  await expect.poll(studio.read).toContain('align="center"');
  expect(studio.read()).not.toContain("justify");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await other.page.context().close();
});

test("what waits for a layer that is gone by then is named", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  const other = await dragging(studio);
  await studio.choose("align", "center");
  await expect(page.locator(".field[data-waiting]")).toHaveCount(1);
  await studio.selectLayer(1);
  await page.keyboard.press("Control+d");
  const status = page.locator(".studio-status > p[role=status]");
  await expect(status).toContainText(
    "Window 2 is editing this file. Duplicate Stack waits",
  );
  const stack = source.slice(
    source.indexOf("      <Stack"),
    source.indexOf("      <Box"),
  );
  writeFileSync(studio.file, source.replace(stack, ""));
  await expect(studio.screen().getByText("Alpha")).toHaveCount(0);
  await other.page.mouse.up();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("2 of your changes were not saved");
  await expect(alert).toContainText("Set align on Stack");
  await expect(alert).toContainText("Duplicate Stack");
  await expect(alert).toContainText("The layer is gone");
  await expect(page.locator(".field[data-waiting]")).toHaveCount(0);
  // It stays, whatever comes next.
  await studio.selectLayer(0);
  await type(studio, "24");
  await page.keyboard.press("Enter");
  await expect.poll(studio.read).toContain("gap={24}");
  await expect(alert).toContainText("Duplicate Stack");
  await other.page.context().close();
});

test("an action that waits can be cancelled, and the browser asks before it is lost", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  const other = await dragging(studio);
  await page.keyboard.press("Control+d");
  const status = page.locator(".studio-status > p[role=status]");
  await expect(status).toContainText(
    "Window 2 is editing this file. Duplicate Text waits",
  );
  await expect(state(page)).toContainText("1 change waits");
  const asked = page.waitForEvent("dialog");
  await page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await studio.button("Cancel Duplicate Text").click();
  await expect(status).not.toContainText("Duplicate");
  await expect(state(page)).not.toContainText("waits");
  await other.page.mouse.up();
  await expect.poll(studio.read).toMatch(/<Box [^>]*width=\{/);
  expect(studio.read().split("Beta")).toHaveLength(2);
  await expect(page.getByRole("alert")).toHaveCount(0);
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
  test("a choice from a menu that was open before is named", async ({
    studio,
    page,
  }) => {
    const other = await studio.another();
    await studio.selectLayer(1);
    await page.getByRole("combobox", { name: "Align", exact: true }).click();
    const option = page.getByRole("option", { name: "center", exact: true });
    await expect(option).toBeVisible();
    await other.page.keyboard.press("Control+j");
    const request = other.page.getByRole("textbox", {
      name: "Request",
      exact: true,
    });
    await request.fill("Add a follow button");
    await request.press("Enter");
    await expect(state(page)).toContainText("is changing");
    // The page hears of the lease before the task. In between, a choice waits as for a window.
    await expect(page.locator("fieldset[data-locked]").first()).toBeAttached();
    await option.click();
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("Set align on Stack");
    await expect(alert).toContainText("You can edit when that is done");
    await expect(page.locator(".field[data-waiting]")).toHaveCount(0);
    await other.page.context().close();
  });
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
    "Window 2 is editing this file. Remove Text waits",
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

test("Delete says that somebody else was faster", async ({ studio, page }) => {
  await studio.selectLayer(3);
  const other = await dragging(studio);
  await page.keyboard.press("Delete");
  const status = page.locator(".studio-status > p[role=status]");
  await expect(status).toContainText("Remove Text waits");
  writeFileSync(studio.file, source.replace("        <Text>Beta</Text>\n", ""));
  await expect(studio.screen().getByText("Beta")).toHaveCount(0);
  await other.page.mouse.up();
  await expect(status).toContainText("The layer was gone already");
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(studio.read()).toContain("Alpha");
  await other.page.context().close();
});
