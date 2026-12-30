import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { expect, test, type Studio } from "./studio";

const css = `@import "./base.css";

/* Offers on the first page */
.promo-tile {
  color: #333333; /* ink */
  padding: 8px;
  border-radius: 4px;
}

.promo-tile:hover { color: red }

.promo-line { gap: 4px }
`;
const base = `.promo-base {\n\tfont-size: 20px\n}\n`;
const other = `export const Other = () => <i className="promo-line" />;\n`;
const source = `import "./page.css";

export default function Page() {
  const size = "line";
  return (
    <main style={{ padding: 24 }}>
      <section className="promo-tile">Tile</section>
      <p className="promo-line unknown">One</p>
      <p className="promo-base">Base</p>
      <p className={size === "line" ? "promo-base" : undefined}>Code</p>
    </main>
  );
}
`;
test.use({
  source,
  files: { "page.css": css, "base.css": base, "other.tsx": other },
});

const at = (studio: Studio, name: string) =>
  resolve(dirname(studio.file), name);
const read = (studio: Studio, name = "page.css") =>
  readFileSync(at(studio, name), "utf8");
const select = (studio: Studio, text: string) =>
  studio.layers().filter({ hasText: text }).first().click();

test("a rule of plain CSS is edited in its file", async ({ studio, page }) => {
  await select(studio, "Tile");
  const section = page.getByRole("region", { name: "Style sheet" });
  const note = section.getByRole("note");
  await expect(note).toContainText(".promo-tile is global");
  await expect(note).toContainText("It is used by 1 element.");
  await expect(section).toContainText("page.css:4");
  await expect(
    section.getByRole("group", { name: ".promo-tile:hover" }),
  ).toContainText("A rule for :hover");

  const tile = studio.screen().getByText("Tile");
  const padding = section.getByRole("textbox", { name: "padding of" });
  await padding.fill("12");
  await padding.press("Enter");
  const wide = css.replace("padding: 8px", "padding: 12px");
  await expect.poll(() => read(studio)).toBe(wide);
  await expect(tile).toHaveCSS("padding", "12px");
  await expect(tile).not.toHaveAttribute("style", /padding/);
  await page.reload();
  await studio.loaded();
  // It is still a step of this window.
  await studio.button("Undo").click();
  await expect.poll(() => read(studio)).toBe(css);
  // Another program saves the file.
  await select(studio, "Tile");
  writeFileSync(at(studio, "page.css"), css.replace("4px;", "6px;"));
  await expect(
    section.getByRole("textbox", { name: "border-radius of" }),
  ).toHaveValue("6px");
  expect(studio.read()).toBe(source);
});

test("a global class says who else has it", async ({ studio, page }) => {
  await select(studio, "One");
  const section = page.getByRole("region", { name: "Style sheet" });
  await expect(section.getByRole("note")).toContainText(
    "It is used by 2 elements in 2 files. A change applies to all of them.",
  );
  await expect(section.getByRole("note")).toHaveCount(1);
  const gap = section.getByRole("textbox", { name: "gap of" });
  await gap.fill("9");
  await gap.press("Enter");
  await expect
    .poll(() => read(studio))
    .toBe(css.replace("gap: 4px", "gap: 9px"));
});

test("a style sheet that another one imports is edited as well", async ({
  studio,
  page,
}) => {
  await select(studio, "Base");
  const section = page.getByRole("region", { name: "Style sheet" });
  await expect(section.getByRole("note")).toContainText(
    "It is used by 2 elements.",
  );
  const size = section.getByRole("textbox", { name: "font-size of" });
  await size.fill("30");
  await size.press("Enter");
  await expect
    .poll(() => read(studio, "base.css"))
    .toBe(base.replace("20px", "30px"));
  await expect(studio.screen().getByText("Base")).toHaveCSS(
    "font-size",
    "30px",
  );
  // Code chooses the class of this one, so its rule is not shown.
  await select(studio, "Code");
  await expect(section).toHaveCount(0);
});

test("a class without a rule says so, and gets one in the style sheet of the screen", async ({
  studio,
  page,
}) => {
  await select(studio, "Tile");
  const missing = page.getByRole("note").filter({ hasText: "No rule for" });
  const rules = page.getByRole("region", { name: "Style sheet" });
  await expect(rules).toContainText("page.css:4");
  await expect(missing).toHaveCount(0);
  const classes = page.getByRole("textbox", { name: "Classes" });
  await classes.fill("zestful");
  await classes.press("Enter");
  await expect(missing).toHaveText(/No rule for \.zestful yet\./);
  await missing
    .getByRole("button", { name: "Create .zestful in page.css" })
    .click();
  await expect.poll(() => read(studio)).toBe(`${css}\n.zestful {\n}\n`);
  await expect(missing).toHaveCount(0);
  const rule = rules.getByRole("group", { name: ".zestful" });
  // Studio counts who else has the class first.
  const add = rule.getByRole("button", { name: "Add gap to .zestful" });
  await expect(add).toBeEnabled({ timeout: 60_000 });
  await add.click();
  const gap = rule.getByRole("textbox", { name: "gap of .zestful" });
  await gap.fill("6");
  await gap.press("Enter");
  await expect
    .poll(() => read(studio))
    .toBe(`${css}\n.zestful {\n  gap: 6px;\n}\n`);
  // One step each.
  await studio.button("Undo").click();
  await expect.poll(() => read(studio)).toBe(`${css}\n.zestful {\n}\n`);
  await studio.button("Undo").click();
  await expect.poll(() => read(studio)).toBe(css);
  await expect(missing).toHaveCount(1);
  expect(studio.read()).toContain('className="zestful"');
});

test("several elements get one rule for the class that they share", async ({
  studio,
  page,
}) => {
  await select(studio, "One");
  await studio
    .layers()
    .filter({ hasText: "Base" })
    .first()
    .click({ modifiers: ["ControlOrMeta"] });
  const classes = page.getByRole("textbox", { name: "Classes" });
  await classes.fill("zestful");
  await classes.press("Enter");
  await expect
    .poll(() => studio.read().match(/className="zestful"/g)?.length)
    .toBe(2);
  const create = page.getByRole("button", { name: "Create .zestful in" });
  await expect(create).toHaveCount(1);
  await create.click();
  await expect.poll(() => read(studio)).toBe(`${css}\n.zestful {\n}\n`);
  await expect(create).toHaveCount(0);
  await studio.button("Undo").click();
  await expect.poll(() => read(studio)).toBe(css);
});

test("a rule that is written later shows without a reload", async ({
  studio,
  page,
}) => {
  await select(studio, "One");
  const section = page.getByRole("region", { name: "Style sheet" });
  await expect(section.getByRole("note")).toHaveCount(1);
  writeFileSync(
    at(studio, "page.css"),
    css + "\n.unknown {\n  opacity: 0.5;\n}\n",
  );
  await expect(
    section.getByRole("textbox", { name: "opacity of .unknown" }),
  ).toHaveValue("0.5");
});

test.describe("a screen without a style sheet", () => {
  test.use({
    source: `export default function Page() {
  return (
    <main>
      <p className="lonely">Bare</p>
    </main>
  );
}
`,
    files: {},
  });
  test("says so for a class without a rule, and offers the assistant", async ({
    studio,
    page,
  }) => {
    await select(studio, "Bare");
    const missing = page.getByRole("note").filter({ hasText: "No rule for" });
    await expect(missing).toContainText("The screen has no plain style sheet");
    await missing.getByRole("button", { name: "Ask the assistant" }).click();
    // There is none in the tests, so it says how to get one.
    await expect(
      page.getByRole("heading", { name: "Connect an assistant" }),
    ).toBeVisible();
  });
});
