import type { Page } from "@playwright/test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { expect, test } from "./studio";

const file = (body: string, names: string, before = "") => `import {
${names
  .split(" ")
  .map((n) => `  ${n},\n`)
  .join("")}} from "@lesomnus/nox";

export default function Screen() {
${before}  return (
    ${body}
  );
}
`;
const region = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

test("a new screen takes any name and says where to begin", async ({
  studio,
  page,
}) => {
  await studio.button("New screen").click();
  const dialog = page.getByRole("dialog", { name: "New screen" });
  const name = dialog.getByRole("textbox", { name: "Name" });
  await name.fill("한글");
  await expect(name).toHaveAccessibleDescription(/at least one letter/);
  await name.fill("QA Settings");
  await expect(name).toHaveAccessibleDescription(
    "The file will be qa-settings.tsx.",
  );
  const folder = dialog.getByRole("combobox", { name: "Folder" });
  const place = await folder.inputValue();
  await folder.fill("../outside");
  await expect(folder).toHaveAccessibleDescription(/inside of the project/);
  await expect(name).toHaveAccessibleDescription(/qa-settings/);
  await folder.fill(place);
  const path = resolve(dirname(studio.file), "qa-settings.tsx");
  try {
    await studio.button("Create screen").click();
    await expect.poll(() => existsSync(path)).toBe(true);
    expect(readFileSync(path, "utf8")).toContain("function QaSettings()");
    await expect(studio.layers()).toHaveCount(1);
    await expect(studio.layers().first()).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const start = region(page, "Start here");
    await expect(start).toContainText("goes into the Stack");
    await start.getByRole("button", { name: "Add a component" }).click();
    await page
      .getByRole("combobox", { name: "Find a component" })
      .fill("button");
    await page.keyboard.press("Enter");
    await expect.poll(() => readFileSync(path, "utf8")).toContain("<Button");
    await expect(start).toHaveCount(0);
  } finally {
    rmSync(path, { force: true });
  }
});

test.describe("a text in a card in a card", () => {
  const source = file(
    `<Stack gap="md" padding="lg">
      <Box padding="md">
        <Stack gap="xs" padding="md">
          <Text>Deep down</Text>
        </Stack>
      </Box>
    </Stack>`,
    "Box Stack Text",
  );
  test.use({ source });
  test("is typed into after one double click", async ({ studio, page }) => {
    await studio.click(studio.node(3), { clickCount: 2 });
    await expect(page.locator(".text-editor, [contenteditable]")).toHaveCount(
      1,
    );
    await page.keyboard.press("Control+a");
    await page.keyboard.type("Up here");
    await page.keyboard.press("Enter");
    await studio.saved(source.replace("Deep down", "Up here"));
    await expect(studio.layers().nth(3)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // Beside the text it still goes one level deeper.
    await studio.selectLayer(0);
    const box = await studio.box(studio.node(2));
    await page.mouse.dblclick(box.x + 4, box.y + 4);
    await expect(studio.layers().nth(2)).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

test.describe("an override of a breakpoint", () => {
  test.use({
    source: file(
      `<Grid columns={3} gap="sm" below={{ width: 200 }}>
      <Text>One</Text>
    </Grid>`,
      "Grid Text",
    ),
  });
  test("is ready to be typed over", async ({ studio, page }) => {
    await studio.selectLayer(0);
    await studio.button("Add override, below 200").click();
    await page.getByRole("menuitem", { name: "Columns" }).click();
    const columns = studio.field("rule 1 columns");
    await expect(columns).toBeFocused();
    await page.waitForTimeout(300);
    await expect(columns).toBeFocused();
    await page.keyboard.type("1");
    await page.keyboard.press("Enter");
    await expect
      .poll(studio.read)
      .toContain("below={{ width: 200, columns: 1 }}");
  });
});

test.describe("a dialog", () => {
  test.use({ source: file("<Stack>\n    </Stack>", "Stack") });
  test("closes with its own button as soon as it has a state", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(0);
    await page.keyboard.press("/");
    await page
      .getByRole("combobox", { name: "Find a component" })
      .fill("dialog");
    await page.keyboard.press("Enter");
    await expect.poll(studio.read).toContain("<Dialog open={false}");
    await region(page, "State").getByRole("button").click();
    const review = page.getByRole("group", { name: "Code to add" });
    await expect(review).toContainText("<Button onClick={() => setDialogOpen");
    await review.getByRole("button", { name: "Apply" }).click();
    await expect
      .poll(studio.read)
      .toMatch(
        /<Button type="button" onClick=\{\(\) => setDialogOpen\(false\)\}/,
      );
  });
});

test.describe("a section", () => {
  test.use({ source: file("<Stack>\n    </Stack>", "Stack") });
  test("is called like its heading and has a Stack for the space", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(0);
    await page.keyboard.press("/");
    await page
      .getByRole("combobox", { name: "Find a component" })
      .fill("section");
    await page.keyboard.press("Enter");
    await expect.poll(studio.read).toContain('<SectionHeading title="Section"');
    await expect(region(page, "Advice")).toContainText("The Stack in it");
    await studio.selectLayer(2);
    const title = page.getByRole("textbox", { name: "Title", exact: true });
    await title.fill("Privacy");
    await title.press("Enter");
    await expect.poll(studio.read).toContain('<Section aria-label="Privacy">');
    expect(studio.read()).toContain('<SectionHeading title="Privacy"');
  });
});

test.describe("a button that destroys something", () => {
  test.use({
    source: file('<Button type="button">Delete account</Button>', "Button"),
  });
  test("says which variants there are", async ({ studio, page }) => {
    await studio.selectLayer(0);
    await expect(region(page, "Advice")).toContainText(
      "default, solid, outline and toolbar",
    );
  });
});

test.describe("on the canvas", () => {
  const source = file(
    `<Stack gap={40} padding={40}>
      <Box radius={4} width={30} height={30} background="raised" />
      <Stack direction="row" gap={8} padding={8}>
        <Text>One</Text>
        <Text>Two</Text>
        <Text>Three</Text>
      </Stack>
      <Box padding={16}>
        <Text>Below</Text>
      </Box>
    </Stack>`,
    "Box Stack Text",
  );
  test.use({ source });
  test("a small box has handles for its radius", async ({ studio, page }) => {
    await studio.selectLayer(1);
    const handle = studio.button("Radius top left");
    await expect(handle).toBeVisible();
    await studio.dragBy(handle, 5, 5);
    await page.mouse.up();
    await expect.poll(studio.read).not.toContain("radius={4}");
    expect(studio.read()).toMatch(/radius=/);
  });
  test("layers are put in another order at a tenth of the size", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(3);
    const canvas = (await region(page, "Canvas").boundingBox())!;
    await page.mouse.move(canvas.x + 200, canvas.y + 200);
    await page.keyboard.down("Control");
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 100);
    await page.keyboard.up("Control");
    await expect(page.getByRole("button", { name: "Zoom 10%" })).toBeVisible();
    const one = await studio.center(studio.node(3));
    const three = await studio.center(studio.node(5));
    await page.mouse.move(one.x, one.y);
    await page.mouse.down();
    await page.mouse.move(three.x + 4, three.y, { steps: 6 });
    await page.mouse.up();
    await studio.saved(
      source
        .replace("        <Text>One</Text>\n", "")
        .replace(
          "<Text>Three</Text>\n",
          "<Text>Three</Text>\n        <Text>One</Text>\n",
        ),
    );
  });
});
