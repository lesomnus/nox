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
  const notice = page.getByRole("status", {
    name: "What the app has around the screen",
  });
  await expect(notice).toContainText(missing);
  // What the browser gives it, and nothing of Studio or Nox.
  const frame = studio.screen();
  await expect(frame.locator("body")).toHaveCSS("font-size", "16px");
  await expect(frame.locator("h1")).toHaveCSS("font-size", "32px");

  await notice.getByRole("button", { name: "Not now" }).click();
  await expect(notice).toHaveCount(0);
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
  await paste('<img src="https://example.com/a.png" />');
  await expect(page.getByRole("alert")).toContainText("fixed properties");
  expect(read()).not.toContain("example.com");
  expect(read()).not.toContain("@lesomnus");
});
