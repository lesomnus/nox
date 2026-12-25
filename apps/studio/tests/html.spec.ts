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
  const content = page.getByRole("textbox", { name: "content" });
  await content.fill("All orders");
  await content.press("Enter");
  let now = source.replace(">Orders<", ">All orders<");
  await studio.saved(now);
  const classes = page.getByRole("textbox", { name: "className" });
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
  const color = page.getByRole("textbox", { name: "color", exact: true });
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
    section.getByRole("spinbutton", { name: "width", exact: true }),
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
  await add.fill("text-lg  md:p-4");
  await add.press("Enter");
  await studio.saved(source.replace("title big", "big text-lg md:p-4"));
  await expect(chips.getByRole("listitem")).toHaveCount(3);
  await add.press("Backspace");
  await studio.saved(source.replace("title big", "big text-lg"));
});
