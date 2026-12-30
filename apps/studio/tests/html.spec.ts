import { expect, test } from "./studio";

const source = `import "./x.css";

export default function Page() {
  const wide = 420;
  return (
    <main style={{ padding: 24 }}>
      <h1 className="title big">Orders</h1>
      <p style={{ color: "#333333", fontSize: 14 }}>Everything at a glance</p>
      <section style={{ width: wide }}>
        <a href="#paper">Paper</a>
        <a href="#ink">Ink</a>
      </section>
    </main>
  );
}
`.replace('import "./x.css";\n\n', "");
test.use({ source });

test("plain elements are selected and edited like components", async ({
  studio,
  page,
}) => {
  const rows = page.getByRole("treeitem");
  await expect(rows).toHaveCount(6);
  const title = studio.screen().getByRole("heading", { name: "Orders" });
  await studio.click(title);
  await expect(studio.selection()).toHaveAttribute("data-layer", "h1");
  const content = page.getByRole("textbox", { name: "Text", exact: true });
  await content.fill("All orders");
  await content.press("Enter");
  let now = source.replace(">Orders<", ">All orders<");
  await studio.saved(now);
  const classes = page.getByRole("textbox", { name: "Classes", exact: true });
  await expect(classes).toHaveValue("title big");
  await classes.fill("title");
  await classes.press("Enter");
  now = now.replace('"title big"', '"title"');
  await studio.saved(now);

  // The canvas edits the text in place.
  const text = studio.screen().getByText("Everything at a glance");
  await studio.click(text);
  await studio.click(text, { clickCount: 2 });
  await page.locator(".text-editor").fill("At a glance");
  await page.locator(".text-editor").press("Enter");
  now = now.replace("Everything at a glance", "At a glance");
  await studio.saved(now);
});

test("inline styles use the controls of the inspector", async ({
  studio,
  page,
}) => {
  await studio.click(studio.screen().getByText("Everything at a glance"));
  const size = studio.field("fontSize");
  await expect(size).toHaveValue("14");
  await size.fill("18");
  await size.press("Enter");
  let now = source.replace("fontSize: 14", "fontSize: 18");
  await studio.saved(now);
  await expect(studio.screen().getByText("Everything at a glance")).toHaveCSS(
    "font-size",
    "18px",
  );
  const color = page.getByRole("textbox", { name: "Color", exact: true });
  await expect(color).toHaveValue("#333333");
  await color.fill("navy");
  await color.press("Enter");
  now = now.replace("#333333", "navy");
  await studio.saved(now);
  // The theme has no part in this element.
  await page.getByRole("button", { name: "Choose color", exact: true }).click();
  await expect(page.locator(".color-panel")).toBeVisible();
  await expect(
    page.getByRole("group", { name: "color theme colors" }),
  ).toHaveCount(0);

  // An element without a style gets one, and loses it with its last member.
  await studio.click(studio.screen().getByRole("heading", { name: "Orders" }));
  const width = studio.field("width");
  await width.fill("200");
  await width.press("Enter");
  const styled = now.replace(
    '<h1 className="title big">Orders</h1>',
    '<h1 className="title big" style={{ width: 200 }}>\n        Orders\n      </h1>',
  );
  await studio.saved(styled);
  await page.getByRole("button", { name: "Reset Width" }).click();
  await studio.saved(now);
});

test("what code decides stays locked with its source", async ({
  studio,
  page,
}) => {
  await page.getByRole("treeitem").filter({ hasText: "section" }).click();
  const section = page.getByRole("region", { name: "Size" });
  await expect(section).toContainText("wide");
  await expect(
    section.getByRole("spinbutton", { name: "Width", exact: true }),
  ).toHaveCount(0);
  expect(studio.read()).toBe(source);
});

test("plain elements are moved, duplicated, wrapped and deleted", async ({
  studio,
  page,
}) => {
  await studio.click(studio.screen().getByText("Ink"), {
    modifiers: ["ControlOrMeta"],
  });
  await expect(studio.selection()).toHaveAttribute("data-layer", "a");
  await page.keyboard.press("Control+[");
  const paper = '        <a href="#paper">Paper</a>\n';
  const ink = '        <a href="#ink">Ink</a>\n';
  await studio.saved(source.replace(paper + ink, ink + paper));
  await page.keyboard.press("Control+d");
  await studio.saved(source.replace(paper + ink, ink + ink + paper));
  await page.keyboard.press("Delete");
  await studio.saved(source.replace(paper + ink, ink + paper));
  await studio.click(studio.screen().getByText("Paper"), {
    modifiers: ["ControlOrMeta"],
  });
  await page.keyboard.press("Shift+a");
  await expect.poll(studio.read).toContain("<Stack");
  expect(studio.read()).toContain('import { Stack } from "@lesomnus/nox";');
});

test("a component of Nox can be inserted into a plain element", async ({
  studio,
  page,
}) => {
  await page.getByRole("treeitem").filter({ hasText: "main" }).click();
  await page.getByRole("tab", { name: "Components" }).click();
  await page
    .getByRole("button", { name: "Insert Button", exact: true })
    .click();
  await expect
    .poll(studio.read)
    .toContain('      <Button type="button">Button</Button>\n    </main>');
  await expect(studio.screen().getByRole("button")).toHaveText("Button");
});

test("classes are chips if the app uses Tailwind", async ({ studio, page }) => {
  await page.route("**/__nox/app", (route) =>
    route.fulfill({
      json: {
        project: { components: [], aliases: [] },
        tailwind: true,
        notices: ["Something does not fit."],
      },
    }),
  );
  await page.reload();
  await studio.loaded();
  await studio.click(studio.screen().getByRole("heading", { name: "Orders" }));
  const chips = page.getByRole("list", { name: "Classes" });
  await expect(chips.getByRole("listitem")).toHaveText(["title", "big"]);
  await page.getByRole("button", { name: "Remove class title" }).click();
  await studio.saved(source.replace("title big", "big"));
  const add = page.getByRole("textbox", { name: "Add class" });
  await add.fill("md:p-4  text-lg");
  await add.press("Enter");
  await studio.saved(source.replace("title big", "big md:p-4 text-lg"));
  await expect(chips.getByRole("listitem")).toHaveCount(3);
  await add.press("Backspace");
  await studio.saved(source.replace("title big", "big md:p-4"));
  // It counts for wide screens only, which no control says, so only the source changes it.
  await expect(
    page.getByRole("button", { name: "Remove class md:p-4" }),
  ).toHaveCount(0);
  await add.press("Backspace");
  await expect(add).toHaveValue("");
  await studio.saved(source.replace("title big", "big md:p-4"));
});

const table = `export default function Page() {
  return (
    <main style={{ padding: 24, color: "teal" }}>
      <h2>Prices</h2>
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor">
        <circle cx={12} cy={12} r={9} />
        <path d="M8 12h8" />
      </svg>
      <table>
        <tbody>
          <tr>
            <td>Ink</td>
            <td>4</td>
          </tr>
          <tr>
            <td>Paper</td>
            <td>9</td>
          </tr>
        </tbody>
      </table>
    </main>
  );
}
`;
const row = (name: string, price: number) => `          <tr>
            <td>${name}</td>
            <td>${price}</td>
          </tr>
`;

test.describe("the structure of HTML", () => {
  test.use({ source: table });

  test("an element changes into a related one", async ({ studio, page }) => {
    await studio.click(studio.screen().getByRole("heading"));
    await page.getByRole("button", { name: "Change component" }).click();
    await expect(
      page.getByRole("menuitem", { name: "Change to h1" }),
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "Change to section" }),
    ).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Change to h3" }).click();
    await studio.saved(table.replaceAll("h2>", "h3>"));
    await expect(studio.selection()).toHaveAttribute("data-layer", "h3");
  });

  test("rows and cells move where a table takes them", async ({
    studio,
    page,
  }) => {
    const rows = page.getByRole("treeitem");
    await rows.filter({ hasText: /^tr/ }).first().click();
    await page.keyboard.press("Control+]");
    await studio.saved(
      table.replace(
        row("Ink", 4) + row("Paper", 9),
        row("Paper", 9) + row("Ink", 4),
      ),
    );
    await studio.button("Undo").click();
    await studio.saved(table);
    const cell = rows.filter({ hasText: "Ink" });
    await cell.click();
    await page.keyboard.press("Control+]");
    await expect
      .poll(studio.read)
      .toContain("<td>4</td>\n            <td>Ink</td>");
    await studio.button("Undo").click();
    await studio.saved(table);

    // Only a cell can take a component. The row says why it does not.
    await rows.filter({ hasText: /^tr/ }).first().click();
    await page.keyboard.press("/");
    const find = page.getByRole("combobox", { name: "Find a component" });
    await find.fill("divider");
    await page.keyboard.press("Enter");
    await expect.poll(studio.read).not.toBe(table);
    expect(studio.read()).toMatch(/<\/table>\n\s*<Divider \/>/);
  });

  test("a drawing has a size and colors, and its parts only a place", async ({
    studio,
    page,
  }) => {
    const rows = page.getByRole("treeitem");
    const drawing = rows.filter({ hasText: /^svg/ });
    await expect(rows.filter({ hasText: "circle" })).toHaveCount(0);
    await studio.click(studio.screen().locator("svg"));
    await expect(studio.selection()).toHaveAttribute("data-layer", "svg");
    await expect(studio.field("width")).toHaveValue("48");
    await studio.field("width").fill("64");
    await studio.field("width").press("Enter");
    let now = table.replace('width="48"', "width={64}");
    await studio.saved(now);
    const stroke = page.getByRole("textbox", { name: "Stroke", exact: true });
    await expect(stroke).toHaveValue("currentColor");
    await stroke.fill("tomato");
    await stroke.press("Enter");
    now = now.replace('"currentColor"', '"tomato"');
    await studio.saved(now);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/svg.png` });

    await drawing.press("ArrowRight");
    await rows.filter({ hasText: "circle" }).click();
    await expect(studio.selection()).toHaveAttribute("data-layer", "circle");
    await page.keyboard.press("Delete");
    await expect(page.getByText("This is a part of a drawing.")).toBeVisible();
    expect(studio.read()).toBe(now);
  });
});

test.describe("a list with classes from code", () => {
  test.use({
    source: `const tone = "warm";

export default function List() {
  return (
    <main className={tone} style={{ padding: 24 }}>
      <ul className={tone}>
        <li>One</li>
      </ul>
    </main>
  );
}
`,
  });
  test("has no locks in Layers", async ({ studio, page }) => {
    await expect(studio.layers()).toHaveCount(3);
    await expect(page.locator(".layer-badge")).toHaveCount(0);
  });
  test("says where a cell goes that is pasted", async ({
    studio,
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("treeitem").filter({ hasText: "ul" }).click();
    await page.evaluate(() => navigator.clipboard.writeText("<td>7</td>"));
    await page.locator(".viewport").focus();
    await page.keyboard.press("Control+v");
    await expect(page.locator("p[role=status]")).toContainText(
      "td belongs directly inside",
    );
  });
  test("shows no other element under the pointer while a text is edited", async ({
    studio,
    page,
  }) => {
    const item = studio.screen().getByText("One");
    await studio.click(item, { modifiers: ["ControlOrMeta"] });
    await studio.click(item, { clickCount: 2 });
    await expect(page.locator(".text-editor")).toBeVisible();
    await page.getByRole("treeitem").filter({ hasText: "main" }).hover();
    await expect(
      page.getByRole("treeitem").filter({ hasText: "main" }),
    ).toHaveAttribute("data-hovered", "true");
    await expect(page.locator(".overlay .hover")).toHaveCount(0);
  });
});

test("HTML as a page has it can be pasted", async ({ studio, page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.locator(".viewport").focus();
  await page.evaluate(
    (text) => navigator.clipboard.writeText(text),
    `<!-- From a page -->
<div class="lead" style="color: rgb(1, 2, 3); font-size: 20px">
  <img src="/logo.png" width="32" alt="A &amp; B">
  <p>One <b>two</b><br>{three} <a href="/x">four</a></p>
</div>`,
  );
  await studio.layers().first().click();
  await page.keyboard.press("Control+v");
  await expect
    .poll(studio.read)
    .toContain(
      '<div className="lead" style={{ color: "rgb(1, 2, 3)", fontSize: "20px" }}>',
    );
  const source = studio.read();
  expect(source).toContain(
    '<img src="/logo.png" width={32} alt="A &amp; B" />',
  );
  expect(source.replace(/\n\s*/g, "")).toContain(
    '<p>One <b>two</b><br />{"{"}three{"}"} <a href="/x">four</a></p>',
  );
});

test.describe("a label beside its field", () => {
  test.use({
    source:
      "export default function Page() {\n  return (\n    <main>\n      <p>One</p>\n    </main>\n  );\n}\n",
  });
  test("is pasted with it", async ({ studio, page }) => {
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    await studio.selectLayer(0);
    await page.evaluate(() =>
      navigator.clipboard.writeText('<label for="q">Q</label><input id="q">'),
    );
    await page.locator(".viewport").focus();
    await page.keyboard.press("Control+v");
    await expect
      .poll(() => studio.read().replace(/\s+/g, " "))
      .toContain('<label htmlFor="q">Q</label> <input id="q" />');
    await expect(studio.screen().getByLabel("Q")).toBeVisible();
  });
});
