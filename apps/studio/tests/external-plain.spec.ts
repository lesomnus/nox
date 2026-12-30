import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expectSameLooks, open, test } from "./external";
import { expect } from "./studio";

// An app that has nothing of Nox, and no setup for Studio.
test.use({
  example: { name: "studio-plain", screen: "src/screens/welcome.tsx" },
});
test.beforeEach(({ app }) => {
  for (const path of ["studio", "nox-studio.config.ts"])
    rmSync(join(app.root, path), { recursive: true, force: true });
});

test("a screen looks like in the app once the setup has what main.tsx has", async ({
  app,
  studio,
}) => {
  test.slow();
  const { page } = studio;
  await open(studio, "welcome");
  const missing =
    "main.tsx loads styles.css and wraps the app in ThemeProvider. Screens in Studio do not get those.";
  const bar = page.getByRole("region", { name: "Notices" });
  const notice = bar.getByRole("group", {
    name: "What the app has around the screen",
  });
  await expect(bar).toContainText("can look different than in the app");
  await bar.getByRole("button", { name: /Show$/ }).click();
  await expect(notice).toContainText(missing);
  // What the browser gives it, and nothing of Studio or Nox.
  const frame = studio.screen();
  await expect(frame.locator("body")).toHaveCSS("font-size", "16px");
  await expect(frame.locator("h1")).toHaveCSS("font-size", "32px");

  await notice.getByRole("button", { name: "Not now" }).click();
  await expect(bar).toHaveCount(0);
  await page.getByRole("button", { name: /Issues?$/ }).click();
  const issue = page.getByRole("listitem").filter({ hasText: missing });
  await issue.getByRole("button", { name: "Create a setup file…" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a setup file" });
  await expect(dialog.getByLabel("studio/setup.tsx")).toContainText(
    'import "../src/styles.css";',
  );
  await expect(dialog.getByLabel("studio/setup.tsx")).toContainText(
    '<ThemeProvider> from "../src/theme"',
  );
  expect(existsSync(join(app.root, "studio"))).toBe(false);
  await dialog.getByRole("button", { name: "Create the file" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(frame.locator("button")).toHaveCSS("padding-left", "16px");
  await expect(issue).toHaveCount(0);
  expect(app.read("nox-studio.config.ts")).toContain("studio/setup.tsx");
  // It is around the screens and none itself, so no link goes there.
  const routes: { file: string }[] = await page.evaluate(() =>
    fetch("/__nox/routes").then((r) => r.json()),
  );
  expect(routes.map((r) => r.file)).toContain("src/screens/welcome.tsx");
  expect(routes.map((r) => r.file)).not.toContain("studio/setup.tsx");
  await expectSameLooks(app, studio);
});

test("what Studio adds is plain HTML", async ({ app, studio }) => {
  const { page } = studio;
  await open(studio, "welcome");
  await page.getByRole("tab", { name: "Components" }).click();
  const palette = page.locator(".palette");
  await expect(palette.locator("h3").first()).not.toHaveText("Layout");
  await expect(palette.getByRole("note")).toHaveCount(1);
  await expect(palette.getByRole("note")).toContainText("@lesomnus/nox");
  await page.getByRole("tab", { name: "Layers" }).click();
  await studio.layers().filter({ hasText: "Welcome" }).first().click();
  // What would bring Nox into the app says so where it is chosen, and comes after what does not.
  await page.keyboard.press("/");
  await page.getByRole("combobox", { name: "Find a component" }).fill("row");
  const row = page.getByRole("option", { name: "Row", exact: true });
  await expect(row).toContainText("adds @lesomnus/nox to this app");
  await expect(page.getByRole("option").first()).not.toHaveAttribute(
    "aria-disabled",
  );
  await expect(
    page.getByRole("option", { name: "<tr>", exact: true }),
  ).not.toContainText("@lesomnus/nox");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+g");
  await expect
    .poll(() => app.read("src/screens/welcome.tsx"))
    .toMatch(/<div>\s*<h1>Welcome<\/h1>\s*<\/div>/);

  // What is drawn is a div.
  await page.locator(".viewport").focus();
  await page.keyboard.press("r");
  const box = (await studio.screen().locator("main").boundingBox())!;
  const at = { x: box.x + 8, y: box.y + box.height - 4 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 80, at.y + 40, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(() => app.read("src/screens/welcome.tsx"))
    .toMatch(
      /<div\s+style=\{\{ background: "#d9d9d9", width: 80, height: 40 \}\}\s*\/>/,
    );

  await studio.button("New screen").click();
  const dialog = page.getByRole("dialog", { name: "New screen" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("orders");
  await dialog.getByRole("radio", { name: "List" }).check();
  await dialog.getByRole("button", { name: "Create screen" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(studio.screen().locator("table")).toBeVisible();
  expect(app.read("src/screens/orders.tsx")).toContain("<table>");

  // An empty screen has the same templates.
  writeFileSync(
    join(app.root, "src/screens/orders.tsx"),
    "export default function Orders() {\n  return null;\n}\n",
  );
  await page.getByRole("button", { name: "Dashboard" }).click();
  await expect(studio.screen().locator("section")).toHaveCount(3);
  for (const file of ["welcome", "orders"])
    expect(app.read(`src/screens/${file}.tsx`)).not.toContain("@lesomnus");
  rmSync(join(app.root, "src/screens/orders.tsx"));
});

test("HTML and text from the clipboard become plain HTML", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await open(studio, "welcome");
  await studio.layers().filter({ hasText: "Welcome" }).first().click();
  const paste = (text: string) =>
    page.evaluate((given) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", given);
      document.body.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData, bubbles: true }),
      );
    }, text);
  const read = () => app.read("src/screens/welcome.tsx");
  await paste('<section className="card"><h2>Orders</h2></section>');
  await expect
    .poll(read)
    .toMatch(/<section className="card">\s*<h2>Orders<\/h2>\s*<\/section>/);
  await paste("See you");
  await expect.poll(read).toContain("<p>See you</p>");
  // A picture of the app is ordinary HTML. One of another site would load something.
  await paste('<img src="/logo.png" alt="Logo">');
  await expect.poll(read).toContain('<img src="/logo.png" alt="Logo" />');
  await paste('<img src="https://example.com/a.png" />');
  await expect(page.getByRole("alert")).toContainText(
    "img src points to another site",
  );
  expect(read()).not.toContain("example.com");
  expect(read()).not.toContain("@lesomnus");
});

test("the align keys work with plain CSS", async ({ app, studio }) => {
  const { page } = studio;
  await open(studio, "welcome");
  const file = "src/screens/welcome.tsx";
  const before = app.read(file);
  const status = page.locator("p[role=status]");
  const row = (text: string) =>
    studio.layers().filter({ hasText: text }).first();
  const undone = async () => {
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => app.read(file)).toBe(before);
  };
  // One of them is aligned by itself.
  await row("Everything in the shop").click();
  await page.keyboard.press("Alt+h");
  await expect
    .poll(() => app.read(file))
    .toContain('<p style={{ textAlign: "center" }}>');
  await expect(status).toHaveText("Text align of p is center now.");
  await undone();

  // One that shares its line cannot, and what the message says works.
  await row("Help").click();
  await page.keyboard.press("Alt+h");
  await expect(status).toHaveText(
    "a is on a line with others in main. Select all 6 layers in main to align them together.",
  );
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Alt+h");
  await expect
    .poll(() => app.read(file).replace(/\s+/g, " "))
    .toMatch(
      /<main style=\{\{ display: "flex", flexDirection: "column", alignItems: "center",? \}\}/,
    );
  await expect(status).toContainText(
    "main is a flex column now, with align items center.",
  );
  // All of it was one step.
  await undone();

  // Something around it is no dead end either.
  await row("Everything in the shop").click();
  await page.keyboard.press("Shift+a");
  await expect.poll(() => app.read(file)).toMatch(/<div>\s*<p>/);
  // It is selected once Layers has it, which would take the place of an earlier click.
  await expect(row("div")).toHaveAttribute("aria-selected", "true");
  await row("Everything in the shop").click();
  await page.keyboard.press("Alt+d");
  await expect.poll(() => app.read(file)).toContain('textAlign: "end"');
  await expect(status).not.toContainText("Shift+A");
});
