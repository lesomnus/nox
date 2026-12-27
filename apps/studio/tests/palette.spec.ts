import { expect, test } from "./studio";

test("a dialog is shown, selected and filled when it is added", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  await page.keyboard.press("/");
  await page.getByRole("combobox", { name: "Find a component" }).fill("modal");
  await page.keyboard.press("Enter");
  await expect.poll(studio.read).toContain("<DialogTitle>Dialog title");
  const dialog = studio.screen().getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Say what this dialog is about.");
  const row = page.getByRole("treeitem", { selected: true });
  await expect(row).toContainText("Dialog");
  await expect(
    page.getByRole("button", { name: "Show Dialog while designing" }),
  ).toHaveAttribute("aria-pressed", "true");
  // It is one step, and the file does not say that it is open.
  expect(studio.read()).toContain("<Dialog open={false}");
  await page.keyboard.press("Control+z");
  await expect.poll(studio.read).not.toContain("Dialog");
});

test("components are found by the names people know", async ({
  studio,
  page,
}) => {
  await page.getByRole("tab", { name: "Components" }).click();
  const field = page.getByRole("searchbox", { name: "Search components" });
  for (const [query, label] of [
    ["Input", "Text field"],
    ["TextField", "Text field"],
    ["dropdown", "Value menu"],
    ["sheet", "Drawer"],
  ]) {
    await field.fill(query);
    await expect(studio.button(`Insert ${label}`)).toBeVisible();
  }
  // Something that fits nowhere here is found and says what it needs.
  await page.getByRole("tab", { name: "Layers" }).click();
  await studio.selectLayer(0);
  await page.keyboard.press("/");
  const input = page.getByRole("combobox", { name: "Find a component" });
  await input.fill("Dialog title");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("belongs directly");
});

test.describe("a button with its text on its own line", () => {
  test.use({
    source: `import { Stack, Button } from "@lesomnus/nox";
export default () => (
  <Stack gap={8}>
    <Button type="button">
      Follow
    </Button>
  </Stack>
);
`,
  });
  test("never offers its accessible label as content", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(1);
    const inspector = page.getByRole("region", { name: "Properties" });
    const field = page.getByRole("textbox", {
      name: "Accessible label",
      exact: true,
    });
    const section = inspector.getByRole("region", { name: "Accessibility" });
    await expect(section.locator(field)).toBeVisible();
    await expect(section).toContainText("Accessible label");
    const content = inspector.getByRole("region", { name: "Content" });
    await expect(content.locator(field)).toHaveCount(0);
  });
});

test("a new dialog closes when something outside of it is selected", async ({
  studio,
  page,
}) => {
  const add = async (query: string) => {
    await page.keyboard.press("/");
    await page.getByRole("combobox", { name: "Find a component" }).fill(query);
    await page.keyboard.press("Enter");
  };
  const dialog = studio.screen().getByRole("dialog");
  const row = (name: RegExp) =>
    studio.layers().filter({ hasText: name }).first();
  const eye = page.getByRole("button", { name: "Show Dialog while designing" });
  await studio.selectLayer(3);
  await add("dialog");
  await expect(dialog).toBeVisible();
  // What is inside keeps it open.
  await row(/^DialogBody/).click();
  await expect(dialog).toBeVisible();
  await studio.selectLayer(0);
  await expect(dialog).toBeHidden();
  await expect(eye).toHaveAttribute("aria-pressed", "false");

  // Whoever asks for it keeps it.
  await eye.click();
  await expect(dialog).toBeVisible();
  await studio.selectLayer(1);
  await studio.selectLayer(0);
  await expect(dialog).toBeVisible();
  await eye.click();
  await expect(dialog).toBeHidden();

  // The next thing that is inserted goes next to it, which closes it as well.
  await add("drawer");
  const drawer = studio.screen().getByText("Say what this drawer is about.");
  await expect(drawer).toBeVisible();
  await studio.selectLayer(0);
  await add("button");
  await expect(drawer).toBeHidden();
});
