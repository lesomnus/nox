import type { TailwindTheme } from "../src/state/tailwind";
import { expect, test as base, type Studio } from "./studio";

// Tailwind is no dependency of this repository, so the theme is a stub and the page has the CSS of
// the classes it starts with. `vite/tailwind.test.ts` covers where a real theme comes from.
const theme: TailwindTheme = {
  step: 4,
  spacing: {},
  sizes: { md: 448 },
  colors: { "red-500": "#ef4444", white: "#ffffff" },
  text: { sm: 14, base: 16, lg: 18 },
  weights: { normal: 400, bold: 700 },
  radius: { DEFAULT: 4, md: 6 },
};
const css = `.flex{display:flex}.flex-col{flex-direction:column}.gap-2{gap:8px}.p-4{padding:16px}
.text-sm{font-size:14px}.w-80{width:320px}`;
const source = `export default function Page() {
  return (
    <main className="flex flex-col gap-2 p-4 md:gap-8 w-80">
      <style>{\`${css.replace("\n", "")}\`}</style>
      <h1 className="text-sm">Orders</h1>
      <p style={{ padding: 8 }}>Everything at a glance</p>
      <p>Nothing yet</p>
    </main>
  );
}
`;
const test = base.extend<{ studio: Studio }>({
  studio: async ({ studio, page }, use) => {
    await page.route("**/__nox/app", (route) =>
      route.fulfill({
        json: {
          project: { components: [], aliases: [] },
          tailwind: true,
          utilities: theme,
          notices: [],
        },
      }),
    );
    await page.reload();
    await studio.loaded();
    await use(studio);
  },
});
test.use({ source });

test("dragging a gap or a padding changes the class", async ({
  studio,
  page,
}) => {
  await page.getByRole("treeitem").filter({ hasText: "main" }).click();
  const drag = async (handle: string, by: number) => {
    const box = (await page
      .getByRole("button", { name: handle })
      .first()
      .boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + by / 2, { steps: 4 });
    await page.mouse.move(x, y + by, { steps: 4 });
  };
  const main = studio.screen().locator("main");
  await drag("Padding top", 9);
  // The CSS of the new class is not there yet, and the page shows it anyway.
  await expect(main).toHaveCSS("padding-top", "24px");
  // Neither is it when the page shows the draft that has the class.
  await expect(main).toHaveClass(/p-6/);
  await page.waitForTimeout(1000);
  await expect(main).toHaveCSS("padding-top", "24px");
  await page.mouse.up();
  let now = source.replace(" p-4 md", " p-6 md");
  await studio.saved(now);
  await drag("Gap", 8);
  await expect(main).toHaveCSS("row-gap", "16px");
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/tailwind.png` });
  await page.mouse.up();
  now = now.replace(" gap-2 ", " gap-4 ");
  await studio.saved(now);
  await studio.button("Undo").click();
  await studio.button("Undo").click();
  await studio.saved(source);
});

test("the inspector reads and writes utilities", async ({ studio, page }) => {
  await studio.click(studio.screen().getByRole("heading"));
  const size = studio.field("fontSize");
  await expect(size).toHaveValue("14");
  await size.fill("18");
  await size.press("Enter");
  let now = source.replace('"text-sm"', '"text-lg"');
  await studio.saved(now);
  await size.fill("13");
  await size.press("Enter");
  now = now.replace('"text-lg"', '"text-[13px]"');
  await studio.saved(now);
  const color = page.getByRole("combobox", { name: "color", exact: true });
  await color.fill("red-500");
  await color.press("Enter");
  now = now.replace('"text-[13px]"', '"text-[13px] text-red-500"');
  await studio.saved(now);
  await expect(color).toHaveValue("red-500");
  await color.fill("#123456");
  await color.press("Enter");
  now = now.replace("text-red-500", "text-[#123456]");
  await studio.saved(now);
  await page.getByRole("button", { name: "Reset Color" }).click();
  now = now.replace(" text-[#123456]", "");
  await studio.saved(now);

  // An element that has a style keeps to it, and one with neither gets a class.
  await studio.click(studio.screen().getByText("Everything at a glance"));
  await size.fill("18");
  await size.press("Enter");
  now = now.replace("padding: 8 }", "padding: 8, fontSize: 18 }");
  await studio.saved(now);
  await studio.click(studio.screen().getByText("Nothing yet"));
  await size.fill("18");
  await size.press("Enter");
  now = now.replace("<p>Nothing", '<p className="text-lg">Nothing');
  await studio.saved(now);
});

test("what counts at some widths only is shown and stays", async ({
  studio,
  page,
}) => {
  await page.getByRole("treeitem").filter({ hasText: "main" }).click();
  const chips = page.getByRole("list", { name: "Classes" });
  await expect(chips.getByText("md:gap-8")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Remove class md:gap-8" }),
  ).toHaveCount(0);
  await expect(studio.field("gap")).toHaveValue("8");
  await studio.field("gap").fill("20");
  await studio.field("gap").press("Enter");
  await studio.saved(source.replace(" gap-2 ", " gap-5 "));
});

test("a class that is typed waits for another window and joins its classes", async ({
  studio,
  page,
}) => {
  test.setTimeout(180_000);
  const other = await studio.another();
  await page.getByRole("treeitem").filter({ hasText: "h1" }).click();
  const add = page.getByRole("textbox", { name: "Add class" });
  await add.click();
  await page.keyboard.type("font-bol");
  await other.layers().filter({ hasText: "main" }).click();
  await other.dragBy(other.button("Resize right"), 30, 0);
  await expect(page.locator(".save-state")).toContainText("Window 2 is");
  await expect(add).toBeFocused();
  await page.keyboard.type("d");
  await page.keyboard.press("Enter");
  await expect(add).toHaveValue("font-bold");
  await other.page.mouse.up();
  await expect.poll(studio.read).toContain('className="text-sm font-bold"');
  await expect(add).toHaveValue("");
  await expect(add).toBeFocused();
  // Somebody else changes the same classes, and both changes stay.
  await page.keyboard.type("flex");
  await other.layers().filter({ hasText: "h1" }).click();
  const theirs = other.page.getByRole("textbox", { name: /class/i });
  await theirs.fill(
    (await theirs.inputValue()) ? "text-sm font-bold gap-2" : "gap-2",
  );
  await theirs.press("Enter");
  await expect.poll(studio.read).toContain('"text-sm font-bold gap-2"');
  await expect(page.getByRole("list", { name: "Classes" })).toContainText(
    "gap-2",
  );
  await expect(add).toHaveValue("flex");
  await page.keyboard.press("Enter");
  await expect.poll(studio.read).toContain('"text-sm font-bold gap-2 flex"');
  await other.page.context().close();
});

test("a handle in a corner changes the class", async ({ studio, page }) => {
  const round = source
    .replace('<main className="', '<main className="rounded-md ')
    .replace(".flex{", ".rounded-md{border-radius:6px}.flex{");
  studio.write(round);
  await studio.saved(round);
  await page.getByRole("treeitem").filter({ hasText: "main" }).click();
  const main = studio.screen().locator("main");
  await expect(main).toHaveCSS("border-radius", "6px");
  const drag = async (by: number) => {
    const at = (await studio.button("Radius top left").boundingBox())!;
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + by / 2, y + by / 2, { steps: 4 });
    await page.mouse.move(x + by, y + by, { steps: 4 });
  };
  await drag(14);
  await expect(main).toHaveCSS("border-radius", "20px");
  await page.mouse.up();
  const wide = round.replace('"rounded-md ', '"rounded-[20px] ');
  await studio.saved(wide);
  // This one has a name in the theme.
  await drag(-14);
  await page.mouse.up();
  await studio.saved(round);
});
