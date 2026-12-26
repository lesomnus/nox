import type { Page } from "@playwright/test";
import { format } from "prettier";
import { expect, test, type Studio } from "./studio";

const source = `import { useState } from "react";
import { Button, Dialog, Stack, Switch, Text } from "@lesomnus/nox";

export default function Settings() {
  const [setting, setSetting] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  return (
    <Stack gap="md" padding="lg">
      <Stack direction="row" gap="sm">
        <Text>Row</Text>
        <Switch label="Setting" checked={setting} onChange={setSetting} />
      </Stack>
      <Stack>
        <Button onClick={() => setDialogOpen(true)}>Details</Button>
        <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)}>
          <Text>All about it</Text>
        </Dialog>
      </Stack>
    </Stack>
  );
}
`;
test.use({ source });
// n1 is the row with n2 and the Switch n3, n4 the Stack with the Button n5 and the Dialog n6.

const formatted = async (studio: Studio) =>
  expect(await format(studio.read(), { parser: "typescript" })).toBe(
    studio.read(),
  );
const section = (page: Page) =>
  page.getByRole("region", { name: "State", exact: true });
const status = (page: Page) => page.locator(".studio-status > p[role=status]");
const second =
  '<Switch label="Setting" checked={setting2} onChange={setSetting2} />';

test("a copied row has a state of its own", async ({ studio, page }) => {
  await studio.selectLayer(1);
  await page.keyboard.press("Control+d");
  await expect.poll(studio.read).toContain(second);
  expect(studio.read()).toContain(
    "const [setting2, setSetting2] = useState(true);",
  );
  await expect(status(page)).toContainText("a state of its own: setting2");
  await formatted(studio);
  await expect(studio.layers()).toHaveCount(11);
  await expect(studio.layers().nth(4)).toHaveAttribute("aria-selected", "true");

  const copied = studio.read();
  // One step for all of it.
  await page.keyboard.press("Control+z");
  await studio.saved(source);
  await page.keyboard.press("Control+Shift+z");
  await studio.saved(copied);

  await page.keyboard.press("p");
  const switches = studio.screen().getByRole("switch");
  await switches.nth(1).click();
  await expect(switches.nth(1)).not.toBeChecked();
  await expect(switches.nth(0)).toBeChecked();
});

test("copies that are pasted or dragged have their own as well", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect.poll(studio.read).toContain(second);
  await page.keyboard.press("Control+z");
  await studio.saved(source);

  await studio.selectLayer(1);
  const from = await studio.center(studio.node(2));
  const to = await studio.center(studio.node(5));
  await page.keyboard.down("Alt");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y - 20, { steps: 8 });
  await page.mouse.move(to.x, to.y - 40, { steps: 4 });
  await page.keyboard.up("Alt");
  await page.keyboard.down("Alt");
  await page.mouse.move(to.x, to.y - 41);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect.poll(studio.read).toContain(second);
  await formatted(studio);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+z");
  await studio.saved(source);
});

test("the button in a copy opens the dialog in the copy", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(4);
  await page.keyboard.press("Control+d");
  await expect
    .poll(studio.read)
    .toContain(
      "<Dialog open={dialogOpen2} onClose={() => setDialogOpen2(false)}>",
    );
  expect(studio.read()).toContain(
    "<Button onClick={() => setDialogOpen2(true)}>",
  );
  expect(studio.read()).toContain(
    "<Button onClick={() => setDialogOpen(true)}>",
  );
});

test("controls can share a state and be separated again", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  await page.keyboard.press("Control+d");
  await expect.poll(studio.read).toContain(second);
  const separate = studio.read();
  await studio.saved(separate);
  await expect(studio.layers().nth(4)).toHaveAttribute("aria-selected", "true");
  await studio.selectLayer(6);
  await expect(section(page)).toBeVisible();
  await page.getByRole("combobox", { name: "State", exact: true }).click();
  await page.getByRole("option", { name: /^setting\b/ }).click();
  // What nothing uses any more goes away.
  await expect.poll(studio.read).not.toContain("setting2");
  await expect(section(page)).toContainText("changes together with Switch");
  await formatted(studio);
  // It is on purpose.
  const count = page.getByRole("button", { name: /Issues?$/ });
  await expect(count).not.toContainText(/\d/);
  await page.getByRole("combobox", { name: "State", exact: true }).click();
  await page.getByRole("option", { name: "A state of its own" }).click();
  await expect.poll(studio.read).toBe(separate);
});

test("a state is called like its label, also after that changes", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  const label = page.getByRole("textbox", { name: "Label", exact: true });
  await label.fill("Dark mode");
  await label.press("Enter");
  await studio.saved(
    source
      .replace("[setting, setSetting]", "[darkMode, setDarkMode]")
      .replace(
        'label="Setting" checked={setting} onChange={setSetting}',
        'label="Dark mode" checked={darkMode} onChange={setDarkMode}',
      ),
  );
  await page.keyboard.press("Control+z");
  await studio.saved(source);
});

test.describe("two controls with one state", () => {
  test.use({
    source: source.replace(
      "        <Text>Row</Text>\n",
      '        <Switch label="Sound" checked={setting} onChange={setSetting} />\n',
    ),
  });
  test("are an issue until somebody separates them or wants it", async ({
    studio,
    page,
  }) => {
    await page.getByRole("button", { name: /Issues?$/ }).click();
    const issue = page
      .locator(".issues li")
      .filter({ hasText: "change together" });
    await expect(issue).toContainText(
      "Switch “Setting” and Switch “Sound” change together, because both have the state “setting”.",
    );
    const before = studio.read();
    await issue.getByRole("button", { name: /^Give it its own/ }).click();
    await expect.poll(studio.read).toContain(second);
    await expect(issue).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await studio.saved(before);
    await expect(issue).toHaveCount(1);
    await studio.selectLayer(3);
    await section(page).getByRole("button", { name: "Keep it shared" }).click();
    await expect(issue).toHaveCount(0);
    expect(studio.read()).toBe(before);
  });
});
