import { check } from "prettier";
import { layer, onElementOnly, open, test, type App } from "./external";
import { expect, type Studio } from "./studio";

// What an element with a class says, in an app without Nox and Tailwind: its rule has the values,
// so that a media query can have others.
const css = `.card {
  gap: 8px;
  border-bottom: 2px solid red;
}

@media (max-width: 640px) {
  .card {
    gap: 4px;
  }
}

.shared {
  color: green;
}
`;
const welcome = `import styles from "./welcome.module.css";

export default function Welcome() {
  return (
    <main>
      <ul>
        <li>One</li>
        <li>Two</li>
      </ul>
      <div className={styles.card} style={{ display: "grid", gap: 24 }}>
        Card
      </div>
      <p className={styles.shared}>First</p>
      <p className={styles.shared}>Second</p>
    </main>
  );
}
`;
const plain = `main.title {
  padding: 30px;
}

.title {
  padding: 10px;
}

@media (max-width: 640px) {
  .title {
    padding: 5px;
  }
}
`;
const account = `import "./account.css";

export default function Account() {
  return <main className="title">Account</main>;
}
`;
const files = {
  css: "src/screens/welcome.module.css",
  welcome: "src/screens/welcome.tsx",
  plain: "src/screens/account.css",
  account: "src/screens/account.tsx",
};
test.use({
  example: {
    name: "studio-plain",
    screen: "src/screens/welcome.tsx",
    files: {
      [files.css]: css,
      [files.welcome]: welcome,
      [files.plain]: plain,
      [files.account]: account,
    },
  },
});
/** The uses of a class are counted before it can be changed. */
const COUNT = { timeout: 60_000 };
const widen = ({ page }: Studio, width: string) =>
  page
    .getByRole("radiogroup", { name: "Frame width" })
    .first()
    .getByRole("radio", { name: width, exact: true })
    .click();
const region = ({ page }: Studio, name: string) =>
  page.getByRole("region", { name, exact: true });
const sheet = (studio: Studio) => region(studio, "Style sheet");
const field = (studio: Studio, name: string) =>
  sheet(studio).getByRole("textbox", { name, exact: true });
const pick = async (
  studio: Studio,
  menu: string,
  option: string | RegExp,
  within = studio.page.locator("body"),
) => {
  const box = within.getByRole("combobox", { name: menu, exact: true });
  await expect(box).toBeEnabled(COUNT);
  await box.click();
  await studio.page.getByRole("option", { name: option }).click();
};
const expectTidy = async (app: App) => {
  for (const [file, parser] of [
    [files.css, "css"],
    [files.welcome, "typescript"],
  ])
    expect(await check(app.read(file), { parser })).toBe(true);
};

test("a layout that is given after the class can be another one on a phone", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await open(studio, "welcome");
  await widen(studio, "960");
  const list = studio.screen().locator("ul");
  await layer(studio, "ul").click();
  await sheet(studio).getByRole("button", { name: "Give it a class" }).focus();
  await page.keyboard.press("Enter");
  // The button is gone, and the keyboard goes on in the rule that it made.
  await expect(
    sheet(studio).getByRole("group", { name: ".list" }),
  ).toBeFocused();
  await expect(
    region(studio, "New values").getByRole("combobox"),
  ).toContainText(".list");
  const classed = app.read(files.welcome);
  expect(classed).toContain("<ul className={styles.list}>");

  const layout = region(studio, "Layout");
  await pick(studio, "Display", "grid", layout);
  await expect
    .poll(() => app.read(files.css))
    .toBe(`${css}\n.list {\n  display: grid;\n}\n`);
  const columns = layout.getByRole("textbox", {
    name: "Grid template columns",
  });
  await columns.fill("1fr 1fr 1fr");
  await columns.press("Enter");
  await expect
    .poll(() => app.read(files.css))
    .toContain("  display: grid;\n  grid-template-columns: 1fr 1fr 1fr;\n");
  expect(app.read(files.welcome)).toBe(classed);
  const tracks = () =>
    list.evaluate(
      (node) => getComputedStyle(node).gridTemplateColumns.split(" ").length,
    );
  await expect.poll(tracks).toBe(3);
  await expect(columns).toHaveValue("1fr 1fr 1fr");

  await widen(studio, "480");
  await pick(
    studio,
    "Where the grid-template-columns of .list counts",
    "Another value up to 640px",
  );
  const narrow = field(studio, "grid-template-columns of .list up to 640px");
  await expect(narrow).toBeFocused();
  await narrow.fill("1fr");
  await narrow.press("Enter");
  await expect.poll(tracks).toBe(1);
  // The field shows and changes the rule that counts here.
  await expect(columns).toHaveValue("1fr");
  await widen(studio, "960");
  await expect.poll(tracks).toBe(3);
  await expect(columns).toHaveValue("1fr 1fr 1fr");
  expect(app.read(files.welcome)).toBe(classed);
  await expectTidy(app);
});

test("every property can be added to a rule, also in a media query", async ({
  app,
  studio,
}) => {
  await open(studio, "welcome");
  await widen(studio, "480");
  await layer(studio, "div").click();
  const add = (rule: string, name: string) =>
    pick(studio, `Add another property to ${rule}`, name);
  await add(".card up to 640px", "position");
  const position = sheet(studio).getByRole("combobox", {
    name: "position of .card up to 640px",
    exact: true,
  });
  await expect(position).toBeFocused();
  await position.click();
  await studio.page.getByRole("option", { name: "sticky" }).click();
  const first = css.replace("gap: 4px;", "gap: 4px;\n    position: sticky;");
  await expect.poll(() => app.read(files.css)).toBe(first);
  const card = studio.screen().getByText("Card");
  await expect(card).toHaveCSS("position", "sticky");
  await add(".card", "max-width");
  const width = field(studio, "max-width of .card");
  await expect(width).toBeFocused();
  await width.fill("300");
  await width.press("Enter");
  await expect
    .poll(() => app.read(files.css))
    .toContain("  border-bottom: 2px solid red;\n  max-width: 300px;\n}");
  await studio.button("Undo").click();
  await studio.button("Undo").click();
  await expect.poll(() => app.read(files.css)).toBe(css);
});

test("the values of an element move to its class, one or all of them", async ({
  app,
  studio,
}) => {
  await open(studio, "welcome");
  await widen(studio, "480");
  await layer(studio, "div").click();
  const card = studio.screen().getByText("Card");
  await expect(card).toHaveCSS("row-gap", "24px");
  await region(studio, "Layout")
    .getByRole("button", { name: "Move gap to .card, replaces 8px" })
    .click();
  const moved = css.replace("gap: 8px", "gap: 24px");
  await expect.poll(() => app.read(files.css)).toBe(moved);
  expect(app.read(files.welcome)).toContain('style={{ display: "grid" }}');
  // The rule for these widths counts again.
  await expect(card).toHaveCSS("row-gap", "4px");
  await studio.button("Undo").click();
  await expect.poll(() => app.read(files.welcome)).toBe(welcome);
  expect(app.read(files.css)).toBe(css);

  const values = region(studio, "New values");
  await expect(values).toContainText("This replaces gap 8px in .card.");
  await values.getByRole("button", { name: "Move all to .card" }).click();
  await expect
    .poll(() => app.read(files.welcome))
    .toContain("<div className={styles.card}>Card</div>");
  expect(app.read(files.css)).toContain(
    ".card {\n  gap: 24px;\n  border-bottom: 2px solid red;\n  display: grid;\n}",
  );
  await expectTidy(app);
  await studio.button("Undo").click();
  await expect.poll(() => app.read(files.welcome)).toBe(welcome);
  expect(app.read(files.css)).toBe(css);
});

test("a class that others have asks first, and the element can go its own way", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await open(studio, "welcome");
  await layer(studio, "p").first().click();
  const values = region(studio, "New values");
  await expect(values).toContainText("2 elements have .shared", COUNT);
  const size = region(studio, "Typography").getByRole("spinbutton", {
    name: "Font size",
  });
  await size.fill("30");
  await size.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("This changes 2 elements");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(size).toHaveValue("");
  expect(app.read(files.css)).toBe(css);
  await onElementOnly(studio);
  await size.fill("30");
  await size.press("Enter");
  await expect
    .poll(() => app.read(files.welcome))
    .toContain("<p className={styles.shared} style={{ fontSize: 30 }}>");
  expect(app.read(files.css)).toBe(css);
});

test("a typed color leaves the line of a border alone", async ({
  app,
  studio,
}) => {
  await open(studio, "welcome");
  await layer(studio, "div").click();
  const looks = region(studio, "Appearance");
  const bottom = looks.getByRole("textbox", { name: "Border bottom" });
  await expect(bottom).toHaveValue("2px solid red");
  await bottom.fill("#0000ff");
  await bottom.press("Enter");
  await expect
    .poll(() => app.read(files.css))
    .toBe(css.replace("solid red", "solid #0000ff"));
  const said = field(studio, "border-bottom of .card");
  await expect(said).toHaveValue("2px solid #0000ff");
  await said.fill("green");
  await said.press("Enter");
  await expect
    .poll(() => app.read(files.css))
    .toBe(css.replace("solid red", "solid green"));
  // Without a line there is one of a pixel.
  await layer(studio, "ul").click();
  const border = looks.getByRole("textbox", { name: "Border", exact: true });
  await border.fill("#0000ff");
  await border.press("Enter");
  await expect
    .poll(() => app.read(files.welcome))
    .toContain('<ul style={{ border: "1px solid #0000ff" }}>');
});

test("a rule without a value goes, and the menu tells what it replaces", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await open(studio, "welcome");
  await widen(studio, "960");
  await layer(studio, "div").click();
  const menu = "Where the gap of .card up to 640px counts";
  const box = page.getByRole("combobox", { name: menu, exact: true });
  await expect(box).toBeEnabled(COUNT);
  await box.click();
  const every = page.getByRole("option", { name: /^At every width/ });
  await expect(every).toContainText("Replaces 8px");
  await expect(
    page.getByRole("option", { name: /^Only up to 640px/ }),
  ).toContainText("Not in this 960px frame");
  await expect(
    page.getByRole("option", { name: /^Only up to 960px/ }),
  ).not.toContainText("Not in");
  await every.click();
  await expect
    .poll(() => app.read(files.css))
    .toBe(
      css.replace("gap: 8px", "gap: 4px").replace(/@media[^]*?\n}\n\n/, ""),
    );
  await expectTidy(app);
  await studio.button("Undo").click();
  await expect.poll(() => app.read(files.css)).toBe(css);
});

test("a rule that Studio cannot edit is named as the one that wins", async ({
  app,
  studio,
}) => {
  await open(studio, "account");
  await widen(studio, "480");
  await layer(studio, "main").click();
  const rule = (name: string) =>
    sheet(studio).getByRole("group", { name, exact: true });
  for (const name of [".title", ".title up to 640px"]) {
    await expect(rule(name)).toContainText(
      "Another rule wins here: main.title. Studio cannot edit it.",
    );
    await expect(rule(name)).not.toContainText("up to 640px, 2nd");
  }
  // In the class it would change nothing.
  const padding = region(studio, "Spacing").getByRole("spinbutton", {
    name: "Padding",
    exact: true,
  });
  await padding.fill("7");
  await padding.press("Enter");
  await expect
    .poll(() => app.read(files.account))
    .toContain('className="title" style={{ padding: 7 }}');
  expect(app.read(files.plain)).toBe(plain);
});
