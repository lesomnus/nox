import type { Page } from "@playwright/test";
import { format } from "prettier";
import { expect, test, type Studio } from "./studio";

test.use({
  source: `import { Stack } from "@lesomnus/nox";

export default function People() {
  return <Stack gap={16} padding={24}></Stack>;
}
`,
});

const shots = process.env.SHOTS;
const shot = (page: Page, name: string) =>
  shots ? page.screenshot({ path: `${shots}/${name}.png` }) : undefined;
const find = async (page: Page, query: string) => {
  await page.keyboard.press("/");
  await page.getByRole("combobox", { name: "Find a component" }).fill(query);
};
const first = (page: Page) => page.getByRole("option").first();
/** Inserts the best match and returns what the file has then, formatted like Prettier does. */
async function add(studio: Studio, page: Page, query: string, label: string) {
  const before = studio.read();
  await find(page, query);
  await expect(first(page)).toHaveAttribute("aria-label", label);
  await page.keyboard.press("Enter");
  await expect.poll(studio.read).not.toBe(before);
  return tidy(studio);
}
async function tidy(studio: Studio) {
  const source = studio.read();
  await studio.saved(source);
  expect(await format(source, { parser: "typescript" })).toBe(source);
  return source;
}
const layer = (studio: Studio, name: string | RegExp) =>
  studio.layers().filter({ hasText: name }).first();
async function set(page: Page, studio: Studio, name: string, value: string) {
  const field = page.getByRole("spinbutton", { name, exact: true });
  const box = (await field.count())
    ? field
    : page.getByRole("textbox", { name, exact: true });
  await box.fill(value);
  await box.press("Enter");
  return box;
}

test("sections stand side by side, and change their shares and order", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  expect(
    await add(studio, page, "section columns", "Section columns"),
  ).toContain('<SectionGroup columns="2fr 3fr" collapseAt={400}>');
  const section = (name: string) =>
    studio.screen().getByRole("region", { name, exact: true });
  const box = async (name: string) => (await section(name).boundingBox())!;
  await expect(section("Activity")).toBeVisible();
  await shot(page, "columns");
  const wide = await box("Activity");
  expect((await box("Profile")).y).toBeCloseTo(wide.y, 0);
  expect(wide.x).toBeGreaterThan((await box("Profile")).x);
  expect((await box("Contact")).x).toBeCloseTo((await box("Profile")).x, 0);

  await layer(studio, "SectionGroup").click();
  const columns = await set(page, studio, "Columns", "1fr 1fr");
  await expect.poll(studio.read).toContain('columns="1fr 1fr"');
  await tidy(studio);
  await expect
    .poll(async () => (await box("Activity")).width / wide.width)
    .toBeLessThan(0.9);

  // The group throws for any other track, so none reaches the file.
  const source = studio.read();
  for (const value of ["auto", "240px 1fr", "0"]) {
    await columns.fill(value);
    await columns.press("Enter");
    await expect(page.getByRole("alert")).toBeVisible();
    await shot(page, `refused-${value.slice(0, 3)}`);
    expect(studio.read()).toBe(source);
    await columns.press("Escape");
  }

  await set(page, studio, "Collapse at", "2000");
  await expect.poll(studio.read).toContain("collapseAt={2000}");
  await expect
    .poll(async () => (await box("Activity")).y > (await box("Contact")).y)
    .toBe(true);
  await page
    .getByRole("checkbox", { name: "Reverse on collapse", exact: true })
    .click();
  await expect.poll(studio.read).toContain("reverseOnCollapse");
  await tidy(studio);
  await expect
    .poll(async () => (await box("Activity")).y < (await box("Profile")).y)
    .toBe(true);
  await shot(page, "reversed");
});

test("a column goes into a group only, and takes sections", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await find(page, "section column");
  const column = page.getByRole("option", {
    name: "Section column",
    exact: true,
  });
  await expect(column).toHaveAttribute("aria-disabled", "true");
  await expect(column).toContainText(
    "SectionColumn belongs directly inside SectionGroup.",
  );
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  await studio.selectLayer(0);
  await add(studio, page, "section group", "Section group");
  await shot(page, "empty-group");
  await layer(studio, "SectionGroup").click();
  expect(await add(studio, page, "section column", "Section column")).toContain(
    '<SectionColumn>\n          <Section aria-label="Section" style={{ alignContent: "start" }}>',
  );
  await expect(
    studio.screen().getByRole("region", { name: "Section", exact: true }),
  ).toBeVisible();
  await shot(page, "column");
});

test("an avatar and a page transition are inserted and edited", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  expect(await add(studio, page, "avatar", "Avatar")).toContain(
    '<Avatar name="Mina" />',
  );
  const avatar = (name: string) =>
    studio.screen().getByRole("img", { name, exact: true });
  await expect(avatar("Mina")).toHaveText("M");
  await set(page, studio, "Name", "Noor");
  await expect.poll(studio.read).toContain('name="Noor"');
  await studio.saved(studio.read());
  await set(page, studio, "Size", "64");
  await expect.poll(studio.read).toContain("size={64}");
  await tidy(studio);
  await expect(avatar("Noor")).toHaveText("N");
  await expect(avatar("Noor")).toHaveCSS("width", "64px");
  await shot(page, "avatar");

  await studio.selectLayer(0);
  expect(
    await add(studio, page, "page transition", "Page transition"),
  ).toContain("<PageTransition />");
  await expect(studio.selection()).toBeVisible();
  await shot(page, "transition");
  await set(page, studio, "Name", "people");
  await expect.poll(studio.read).toContain('<PageTransition name="people" />');
  await tidy(studio);
});
