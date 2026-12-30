import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Page } from "@playwright/test";
import { board, line } from "./board";
import { expect, test } from "./studio";

const button = "        <Button>Go</Button>\n";
const source = board(
  undefined,
  line("Delta") + button,
  "Box, Button, Stack, Text",
);
test.use({ source });

const status = (page: Page) => page.locator("p[role=status]");

test("properties go to every selected layer in one step", async ({
  studio,
  page,
}) => {
  // The status bar says what was copied, and nothing is written.
  await studio.selectLayer(2);
  await page.keyboard.press("Control+Alt+c");
  await expect(status(page)).toHaveText("Copied 1 property of Text.");
  await studio.selectLayer(3);
  await studio
    .layers()
    .nth(4)
    .click({ modifiers: ["Shift"] });
  await page.keyboard.press("Control+Alt+v");
  const pasted = source
    .replace("<Text>Beta", '<Text size="sm">Beta')
    .replace("<Text>Gamma", '<Text size="sm">Gamma');
  await studio.saved(pasted);
  await expect(status(page)).toHaveText("Pasted 1 property.");
  await page.keyboard.press("Control+z");
  await studio.saved(source);
  await page.keyboard.press("Control+Shift+z");
  await studio.saved(pasted);
});

test("a layer that cannot take a property keeps out of it", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  await page.keyboard.press("Control+Alt+c");
  await studio.selectLayer(7);
  await page.keyboard.press("Control+Alt+v");
  await expect(status(page)).toHaveText(
    "Nothing was pasted; Button has no gap.",
  );
  expect(studio.read()).toBe(source);

  // One of the two takes it.
  await studio.selectLayer(0);
  await page.keyboard.press("Control+Alt+c");
  await studio.selectLayer(5);
  await page.keyboard.press("Control+Alt+v");
  await studio.saved(
    source.replace("<Box padding={16}>", "<Box padding={20}>"),
  );
  await expect(status(page)).toHaveText(
    "Pasted 1 property; Box has no gap; width stays as it is.",
  );
});

test("the menu of a layer has both", async ({ studio, page }) => {
  await studio.selectLayer(2);
  await studio.click(studio.node(2), { button: "right" });
  await page.getByRole("menuitem", { name: "Copy properties" }).click();
  await expect(status(page)).toContainText("Copied 1 property");
  await studio.selectLayer(6);
  await studio.click(studio.node(6), { button: "right" });
  await page.getByRole("menuitem", { name: "Paste properties" }).click();
  await studio.saved(source.replace("<Text>Delta", '<Text size="sm">Delta'));
});

test.describe("a size", () => {
  const sized = board(line("Alpha", ' size="sm" width={120}') + line("Beta"));
  test.use({ source: sized });
  test("comes along only where somebody asks for it", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(2);
    await page.keyboard.press("Control+Alt+c");
    await expect(status(page)).toContainText("Copied 2 properties");
    await studio.selectLayer(3);
    await page.keyboard.press("Control+Alt+v");
    await studio.saved(sized.replace("<Text>Beta", '<Text size="sm">Beta'));
    await expect(status(page)).toHaveText(
      "Pasted 1 property; width stays as it is.",
    );
    // Something else has another size, so the menu does not have it there.
    const item = page.getByRole("menuitem", {
      name: "Paste properties with size",
    });
    await studio.selectLayer(4);
    await studio.click(studio.node(4), { button: "right" });
    await expect(
      page.getByRole("menuitem", { name: "Paste properties" }),
    ).toBeVisible();
    await expect(item).toHaveCount(0);
    await page.keyboard.press("Escape");
    await studio.selectLayer(3);
    await studio.click(studio.node(3), { button: "right" });
    await item.click();
    await expect.poll(() => studio.read()).toMatch(/width=\{120\}>\s*Beta/);
  });
});

test("a field with the keyboard keeps these keys", async ({ studio, page }) => {
  await studio.selectLayer(2);
  await page.keyboard.press("Control+Alt+c");
  await studio.selectLayer(1);
  await studio.field("gap").click();
  await page.keyboard.press("Control+Alt+v");
  await page.keyboard.press("Escape");
  // With Shift it is another shortcut.
  await studio.selectLayer(3);
  await page.keyboard.press("Control+Alt+Shift+v");
  await page.keyboard.press("Control+Alt+x");
  await expect(status(page)).not.toContainText("Pasted");
  expect(studio.read()).toBe(source);
});

test("properties go to another screen", async ({ studio, page }) => {
  const other = resolve(dirname(studio.file), "second.tsx");
  const second = `export default function Second() {
  return (
    <main className="page">
      <p style={{ display: "flex", gap: 2 }}>Other screen</p>
    </main>
  );
}
`;
  writeFileSync(other, second);
  await studio.selectLayer(1);
  await page.keyboard.press("Control+Alt+c");
  await expect(status(page)).toContainText("Copied");
  await page.keyboard.press("Control+o");
  const find = page.getByRole("combobox", { name: "Find a file" });
  await find.fill(other.slice(resolve(".").length + 1));
  await find.press("Enter");
  await expect(studio.screen().getByText("Other screen")).toBeVisible();
  await studio.selectLayer(1);
  await page.keyboard.press("Control+Alt+v");
  const now = () => readFileSync(other, "utf8");
  await expect.poll(now).toBe(second.replace("gap: 2", "gap: 8"));
  await page.keyboard.press("Control+z");
  await expect.poll(now).toBe(second);
  expect(studio.read()).toBe(source);
});

test.describe("a tone", () => {
  const toned = (
    tone: string,
  ) => `import { Alert, Badge, Stack } from "@lesomnus/nox";

export default function Tones() {
  return (
    <Stack>
      <Alert title="No access" tone="danger">
        Ask an owner.
      </Alert>
      <Badge${tone}>Blocked</Badge>
    </Stack>
  );
}
`;
  test.use({ source: toned("") });
  test("is a look, in sight and to copy", async ({ studio, page }) => {
    await studio.selectLayer(1);
    const looks = page.getByRole("region", { name: "Appearance" });
    await expect(looks.getByLabel("Tone", { exact: true })).toBeVisible();
    await page.locator(".viewport").focus();
    await page.keyboard.press("Control+Alt+c");
    await expect(status(page)).toHaveText("Copied 1 property of Alert.");
    await studio.selectLayer(2);
    await expect(looks.getByLabel("Tone", { exact: true })).toBeVisible();
    await expect(looks.getByLabel("Dot", { exact: true })).toBeVisible();
    await page.locator(".viewport").focus();
    await page.keyboard.press("Control+Alt+v");
    await studio.saved(toned(' tone="danger"'));
  });
});
