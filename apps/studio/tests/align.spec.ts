import type { Page } from "@playwright/test";
import { board, line } from "./board";
import { expect, test, type Studio } from "./studio";

const row = '      <Stack gap={8} direction="row" width={300}>';
const source = board(
  line("Alpha") + line("Beta") + line("Gamma"),
  line("Delta"),
).replace("      <Stack gap={8}>", row);
test.use({ source });

const status = (page: Page) => page.locator("p[role=status]");
async function choose(studio: Studio, from: number, to: number) {
  await studio.selectLayer(from);
  await studio
    .layers()
    .nth(to)
    .click({ modifiers: ["Shift"] });
}
const stack = (props: string) =>
  source.replace(row, row.replace(" width={300}>", `${props} width={300}>`));

test("all children align with their container, in one step", async ({
  studio,
  page,
}) => {
  await choose(studio, 2, 4);
  await page.keyboard.press("Alt+d");
  await studio.saved(stack(' justify="end"'));
  await expect(studio.node(1)).toHaveCSS("justify-content", "end");
  await page.keyboard.press("Alt+v");
  await studio.saved(stack(' align="center" justify="end"'));
  await page.keyboard.press("Control+z");
  await studio.saved(stack(' justify="end"'));
  // Its default leaves nothing in the file.
  await page.keyboard.press("Alt+a");
  await studio.saved(source);
  await page.keyboard.press("Alt+Shift+h");
  await studio.saved(stack(' justify="space-between"'));
  await page.keyboard.press("Control+z");
  await studio.saved(source);
  await page.keyboard.press("Control+Shift+z");
  await studio.saved(stack(' justify="space-between"'));
});

test("one child says it for itself, and only across", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  await page.keyboard.press("Alt+s");
  await studio.saved(
    source.replace("<Text>Beta", '<Text alignSelf="end">Beta'),
  );
  await page.keyboard.press("Alt+d");
  await expect(status(page)).toHaveText(
    "Stack lays these out in a row; use Justify of Stack, or select all 3 of them.",
  );
  await page.keyboard.press("Alt+Shift+v");
  await expect(status(page)).toContainText("nothing to distribute up and down");
  await studio.selectLayer(6);
  await page.keyboard.press("Alt+h");
  await expect(status(page)).toContainText("Wrap it in a Stack with Shift+A");
  await studio.selectLayer(0);
  await page.keyboard.press("Alt+h");
  await expect(status(page)).toContainText(
    "Stack is the outermost layer. Put something around it with Shift+A",
  );
  await studio.saved(
    source.replace("<Text>Beta", '<Text alignSelf="end">Beta'),
  );
});

test("what gets narrower offers the full width", async ({ studio, page }) => {
  await studio.selectLayer(0);
  await page.keyboard.press("Alt+h");
  await expect(status(page)).toContainText("outermost layer");
  await studio.selectLayer(5);
  await page.keyboard.press("Alt+h");
  await expect
    .poll(() => studio.read())
    .toMatch(/<Box[^>]* alignSelf="center"/);
  await expect(status(page)).toContainText(
    "Box is only as wide as what is in it now.",
  );
  await page.screenshot({ path: "/tmp/ad37-fill.png" });
  await page.getByRole("button", { name: "Fill", exact: true }).click();
  await expect.poll(() => studio.read()).toMatch(/<Box[^>]* width="fill"/);
  expect((await studio.box(studio.node(5))).width).toBeGreaterThan(300);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await studio.saved(source);
});

test("a message goes once the next action has worked", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await page.keyboard.press("Alt+h");
  await expect(status(page)).toContainText("outermost layer");
  await studio.selectLayer(3);
  await page.keyboard.press("Alt+s");
  await studio.saved(
    source.replace("<Text>Beta", '<Text alignSelf="end">Beta'),
  );
  // Sooner than it would go by itself.
  await expect(status(page)).toHaveText("", { timeout: 1000 });
});

test("a container without room says that nothing moves", async ({
  studio,
  page,
}) => {
  await choose(studio, 1, 5);
  await page.keyboard.press("Alt+s");
  await expect(status(page)).toHaveText(
    "Stack is only as high as what is in it, so nothing moves until it is larger.",
  );
  await studio.saved(source.replace("gap={20}", 'gap={20} justify="end"'));
});

test("the quick actions have the same", async ({ studio, page }) => {
  await choose(studio, 2, 4);
  await page.keyboard.press("Control+/");
  await page.getByRole("combobox", { name: "Find an action" }).fill("align");
  await page.screenshot({ path: "/tmp/ad37-align.png" });
  await page.getByRole("option", { name: "Align horizontal centers" }).click();
  await studio.saved(stack(' justify="center"'));
});

test("keys in a field are not about layers", async ({ studio, page }) => {
  await choose(studio, 2, 4);
  await studio.field("fontSize").or(studio.field("size")).first().click();
  await page.keyboard.press("Alt+s");
  await page.keyboard.press("Alt+Shift+v");
  await page.keyboard.press("Escape");
  await studio.selectLayer(2);
  await choose(studio, 2, 4);
  // Another modifier makes it another shortcut.
  await page.keyboard.press("Alt+Shift+d");
  await expect(status(page)).toHaveText("");
  expect(studio.read()).toBe(source);
});

test.describe("elements of HTML", () => {
  const html = (style: string, own = "") => `export default function Page() {
  return (
    <section style={{ display: "flex"${style}, height: 200 }}>
      <p${own}>One</p>
      <p>Two</p>
    </section>
  );
}
`;
  test.use({ source: html("") });
  test("say it in their style", async ({ studio, page }) => {
    await choose(studio, 1, 2);
    await page.keyboard.press("Alt+v");
    await studio.saved(html(', alignItems: "center"'));
    await page.keyboard.press("Control+z");
    await studio.saved(html(""));
    await studio.selectLayer(1);
    await page.keyboard.press("Alt+s");
    await studio.saved(html("", ' style={{ alignSelf: "end" }}'));
    const box = await studio.box(studio.screen().getByText("One"));
    const around = await studio.box(studio.screen().locator("section"));
    expect(box.y + box.height).toBeGreaterThan(around.y + 150);
  });
});
