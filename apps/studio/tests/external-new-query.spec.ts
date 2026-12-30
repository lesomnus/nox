import { check } from "prettier";
import { layer, onElementOnly, open, test, type App } from "./external";
import { expect, type Studio } from "./studio";

// Values for some widths in an app without a rule for them, and without Nox or Tailwind.
const css = `.grid {
  display: grid;
  gap: 24px;
}

.grid:hover {
  color: red;
}
`;
const twice = `.twice {
  display: grid;
  gap: 24px;
  padding: 4px;
}

@media (max-width: 640px) {
  .twice {
    gap: 8px;
  }
}

@media (max-width: 800px) {
  .twice {
    gap: 10px;
  }
}

@media (width <= 640px) {
  .twice {
    gap: 11px;
  }

  .gone {
    display: none;
  }
}
`;
const welcome = `import styles from "./welcome.module.css";

export default function Welcome() {
  return (
    <main>
      <div className={styles.grid}>
        <p style={{ paddingLeft: 4, color: "red" }}>Bare</p>
      </div>
    </main>
  );
}
`;
const account = `import "./account.css";

export default function Account() {
  return (
    <main>
      <div className="twice">Twice</div>
      <section className="gone">
        <p>Gone</p>
      </section>
      <h1>Heading</h1>
    </main>
  );
}
`;
const files = {
  css: "src/screens/welcome.module.css",
  welcome: "src/screens/welcome.tsx",
  twice: "src/screens/account.css",
  account: "src/screens/account.tsx",
};
test.use({
  example: {
    name: "studio-plain",
    screen: "src/screens/welcome.tsx",
    files: {
      [files.css]: css,
      [files.welcome]: welcome,
      [files.twice]: twice,
      [files.account]: account,
    },
  },
});
const widen = ({ page }: Studio, width: string) =>
  page
    .getByRole("radiogroup", { name: "Frame width" })
    .first()
    .getByRole("radio", { name: width, exact: true })
    .click();
const sheet = ({ page }: Studio) =>
  page.getByRole("region", { name: "Style sheet" });
const field = (studio: Studio, name: string) =>
  sheet(studio).getByRole("textbox", { name, exact: true });
const expectTidy = async (app: App, file: string) => {
  const parser = file.endsWith(".css") ? "css" : "typescript";
  expect(await check(app.read(file), { parser })).toBe(true);
};
/** The uses of a class are counted before it can be changed. */
const COUNT = { timeout: 60_000 };
const where = async (studio: Studio, called: string, option: string) => {
  const menu = studio.page.getByRole("combobox", {
    name: `Where the ${called} counts`,
    exact: true,
  });
  await expect(menu).toBeEnabled(COUNT);
  await menu.click();
  await studio.page.getByRole("option", { name: option, exact: true }).click();
};
const query = (text: string, gap: number, name = "grid") =>
  `\n@media ${text} {\n  .${name} {\n    gap: ${gap}px;\n  }\n}\n`;

test("a value gets another one for some widths, where no rule was", async ({
  app,
  studio,
}) => {
  await open(studio, "welcome");
  await widen(studio, "320");
  const grid = studio.screen().locator("main > div");
  await layer(studio, "div").click();
  await expect(sheet(studio)).toContainText(
    "A rule for :hover. Edit it in the source.",
  );

  // Without a width in the sheet, that of the frame is offered.
  await where(studio, "gap of .grid", "Another value up to 320px");
  const first = css.replace(
    "\n.grid:hover {\n  color: red;\n}\n",
    (hover) => hover + query("(max-width: 320px)", 24),
  );
  await expect.poll(() => app.read(files.css)).toBe(first);
  const narrow = field(studio, "gap of .grid up to 320px");
  await expect(narrow).toBeFocused();
  await narrow.fill("8");
  await narrow.press("Enter");
  const second = first.replace(
    query("(max-width: 320px)", 24),
    query("(max-width: 320px)", 8),
  );
  await expect.poll(() => app.read(files.css)).toBe(second);
  await expect(grid).toHaveCSS("row-gap", "8px");
  await widen(studio, "960");
  await expect(grid).toHaveCSS("row-gap", "24px");
  await expectTidy(app, files.css);

  // From one side to the other, in one step.
  await where(studio, "gap of .grid", "Only above 320px");
  const third = second
    .replace("  gap: 24px;\n", "")
    .replace(
      query("(max-width: 320px)", 8),
      query("(max-width: 320px)", 8) + query("(width > 320px)", 24),
    );
  await expect.poll(() => app.read(files.css)).toBe(third);
  await expect(grid).toHaveCSS("row-gap", "24px");
  await expectTidy(app, files.css);
  for (const before of [second, first, css]) {
    await studio.button("Undo").click();
    await expect.poll(() => app.read(files.css)).toBe(before);
  }
  for (const after of [first, second, third]) {
    await studio.button("Redo").click();
    await expect.poll(() => app.read(files.css)).toBe(after);
  }
  expect(app.read(files.welcome)).toBe(welcome);
});

test("an element without a class gets one, in a CSS Module", async ({
  app,
  studio,
}) => {
  await open(studio, "welcome");
  await layer(studio, "p").click();
  await expect(sheet(studio)).toContainText("This element has no class.");
  await sheet(studio)
    .getByRole("button", { name: "Give it a class in welcome.module.css" })
    .click();
  await expect
    .poll(() => app.read(files.welcome))
    .toBe(
      welcome.replace(
        'style={{ paddingLeft: 4, color: "red" }}',
        "className={styles.text}",
      ),
    );
  const after = `${css}\n.text {\n  padding-left: 4px;\n  color: red;\n}\n`;
  expect(app.read(files.css)).toBe(after);
  await expect(studio.page.getByText(/^Wrote \.text in/)).toHaveText(
    "Wrote .text in welcome.module.css with the padding-left and color that this element had for itself.",
  );
  const text = studio.screen().getByText("Bare");
  await expect(text).toHaveCSS("padding-left", "4px");
  await expect(text).toHaveCSS("color", "rgb(255, 0, 0)");
  await expect(field(studio, "color of .text")).toHaveValue("red");
  for (const file of [files.css, files.welcome]) await expectTidy(app, file);

  // Both files in one step.
  await studio.button("Undo").click();
  await expect.poll(() => app.read(files.welcome)).toBe(welcome);
  expect(app.read(files.css)).toBe(css);
  await expect(text).toHaveCSS("padding-left", "4px");
});

test("an element without a class gets one, in plain CSS", async ({
  app,
  studio,
}) => {
  await open(studio, "account");
  await layer(studio, "h1").click();
  await sheet(studio)
    .getByRole("button", { name: "Give it a class in account.css" })
    .click();
  await expect
    .poll(() => app.read(files.account))
    .toBe(account.replace("<h1>", '<h1 className="title">'));
  expect(app.read(files.twice)).toBe(`${twice}\n.title {\n}\n`);
  const add = sheet(studio).getByRole("button", { name: "Add gap to .title" });
  await expect(add).toBeEnabled(COUNT);
  for (const file of [files.twice, files.account]) await expectTidy(app, file);
  await studio.button("Undo").click();
  await expect.poll(() => app.read(files.account)).toBe(account);
  expect(app.read(files.twice)).toBe(twice);
});

test("a value that another rule beats says so, and is not shown as if it counted", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await open(studio, "account");
  await widen(studio, "480");
  await layer(studio, "div").click();
  const div = studio.screen().getByText("Twice");
  await expect(div).toHaveCSS("row-gap", "11px");
  // One heading for the same widths, however the query is written.
  await expect(sheet(studio).getByRole("heading", { level: 4 })).toHaveText([
    "Up to 640px",
    "Up to 800px",
  ]);
  const first = field(studio, "gap of .twice up to 640px, 1st rule");
  const second = field(studio, "gap of .twice up to 640px, 2nd rule");
  await expect(first).toBeEditable(COUNT);
  await expect(sheet(studio).getByRole("textbox")).toHaveCount(5);
  await first.fill("50px");
  await expect(div).toHaveCSS("row-gap", "11px");
  await first.press("Enter");
  const changed = twice.replace("gap: 8px", "gap: 50px");
  await expect.poll(() => app.read(files.twice)).toBe(changed);
  const rule = sheet(studio).getByRole("group", {
    name: ".twice up to 640px, 1st rule",
  });
  await expect(rule).toContainText("Another rule wins here");
  await rule
    .getByRole("button", { name: ".twice, up to 640px, 2nd rule" })
    .click();
  await expect(second).toBeFocused();
  await second.fill("12px");
  await expect(div).toHaveCSS("row-gap", "12px");
  await second.press("Enter");
  await expect
    .poll(() => app.read(files.twice))
    .toBe(changed.replace("gap: 11px", "gap: 12px"));
  // Where they do not apply, the rule for every width counts again.
  await widen(studio, "960");
  await expect(sheet(studio)).not.toContainText("Another rule wins here");

  // The value of the element goes into the rule in one step.
  await studio.button("Undo").click();
  await studio.button("Undo").click();
  await expect.poll(() => app.read(files.twice)).toBe(twice);
  await onElementOnly(studio);
  await studio.field("gap").fill("9");
  await studio.field("gap").press("Enter");
  await expect
    .poll(() => app.read(files.account))
    .toContain("style={{ gap: 9 }}");
  await expect(sheet(studio)).toContainText(
    "The value of the element itself wins here",
  );
  const own = app.read(files.account);
  await page.getByRole("combobox", { name: "Where the gap counts" }).click();
  await page.getByRole("option", { name: "Only up to 800px" }).click();
  await expect.poll(() => app.read(files.account)).toBe(account);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(app.read(files.twice)).toBe(twice.replace("gap: 10px", "gap: 9px"));
  await studio.button("Undo").click();
  await expect.poll(() => app.read(files.account)).toBe(own);
  expect(app.read(files.twice)).toBe(twice);
});

test("an element that a rule hides says so, instead of its size", async ({
  studio,
}) => {
  await open(studio, "account");
  await widen(studio, "480");
  await layer(studio, "section").click();
  const badge = studio.page.locator(".selection .size-badge");
  await expect(badge).toHaveText("Hidden at this width by .gone, up to 640px");
  await layer(studio, "p").click();
  await expect(badge).toHaveText("Hidden at this width by .gone, up to 640px");
  await widen(studio, "960");
  await expect(badge).toHaveText(/^\d+ × \d+$/);
});

test("the fields of a flex container and of a grid show with it", async ({
  studio,
}) => {
  await open(studio, "account");
  await layer(studio, "section").click();
  const layout = studio.page.getByRole("region", { name: "Layout" });
  await expect(layout.getByText("Justify content")).toHaveCount(0);
  await layout.getByRole("combobox", { name: "Display", exact: true }).click();
  await studio.page.getByRole("option", { name: "flex", exact: true }).click();
  for (const name of ["Flex direction", "Align items", "Justify content"])
    await expect(layout.getByText(name)).toBeVisible();
  await expect(studio.field("gap")).toBeVisible();
  await layout.getByRole("combobox", { name: "Display", exact: true }).click();
  await studio.page.getByRole("option", { name: "grid", exact: true }).click();
  await expect(layout.getByText("Grid template columns")).toBeVisible();
  await expect(layout.getByText("Flex direction")).toHaveCount(0);
});

test("a border goes to one side only", async ({ app, studio }) => {
  const { page } = studio;
  await open(studio, "account");
  await layer(studio, "h1").click();
  const looks = page.getByRole("region", { name: "Appearance" });
  const mode = (name: string) =>
    looks
      .getByRole("radiogroup", { name: "Border sides" })
      .getByRole("radio", { name })
      .click();
  await mode("Each side");
  const width = looks.getByRole("spinbutton", { name: "Border bottom width" });
  await width.fill("2");
  await width.press("Enter");
  const heading = studio.screen().getByText("Heading");
  await expect(heading).toHaveCSS("border-bottom-width", "2px");
  await expect(heading).toHaveCSS("border-top-width", "0px");
  await expect
    .poll(() => app.read(files.account))
    .toBe(
      account.replace("<h1>", '<h1 style={{ borderBottom: "2px solid" }}>'),
    );
  await expect(looks.getByText("Border bottom", { exact: true })).toBeVisible();
  await mode("All sides");
  await expect
    .poll(() => app.read(files.account))
    .toBe(account.replace("<h1>", '<h1 style={{ border: "2px solid" }}>'));
  await expect(heading).toHaveCSS("border-top-width", "2px");
  await expectTidy(app, files.account);
  await mode("Each side");
  await expect(heading).toHaveCSS("border-left-width", "2px");
  await expect
    .poll(() => app.read(files.account))
    .toContain('borderLeft: "2px solid"');
  await expectTidy(app, files.account);
});
