import { expect, test } from "./studio";

const long =
  "quarterly-revenue-report-for-the-northern-european-region-and-its-subsidiaries";
test.use({ viewport: { width: 1440, height: 900 } });

test("no name pushes a control out of the left panel", async ({
  studio,
  page,
}) => {
  test.slow();
  await studio.button("New screen").click();
  const dialog = page.getByRole("dialog", { name: "New screen" });
  await dialog.getByRole("textbox", { name: "Name" }).fill(long);
  await dialog.getByRole("radio", { name: "Dashboard" }).check();
  await dialog.getByRole("button", { name: "Create screen" }).click();
  await expect(dialog).toHaveCount(0);
  await studio.loaded();
  await studio.selectLayer(0);
  const panel = page.getByRole("region", { name: "Layers and components" });
  const handle = page.getByRole("separator", { name: "Resize left panel" });
  /** What reaches over the edge of the panel, or over the one of its row. */
  const outside = () =>
    panel.evaluate((panel) => {
      const { right } = panel.getBoundingClientRect();
      return [...panel.querySelectorAll("button, input, [role=img], svg")]
        .filter((node) => node.getBoundingClientRect().right > right + 0.5)
        .map((node) => node.getAttribute("aria-label") ?? node.outerHTML);
    });
  for (const width of [1024, 1440, 1920])
    for (const zoom of [0.8, 1, 1.5]) {
      await studio.resize(Math.round(width / zoom), Math.round(900 / zoom));
      for (const key of ["Home", "End"]) {
        if (await handle.isVisible()) await handle.press(key);
        await expect.poll(outside, `${width} px at ${zoom}`).toEqual([]);
      }
    }
  const name = panel.getByRole("button", { name: long, exact: true });
  await expect(name).toHaveAttribute("title", new RegExp(long));
});

test.describe("a page that is taller than what Studio draws", () => {
  test.use({
    source: `import { Box, Stack, Text } from "@lesomnus/nox";

export default function Tall() {
  return (
    <Stack>
      <Box height={24000} />
      <Text>The end</Text>
    </Stack>
  );
}
`,
  });
  test("says so at a layer below its end", async ({ studio, page }) => {
    await studio.selectLayer(2);
    const note = page.locator(".beyond");
    await expect(note).toContainText("is below what Studio draws (20,000 px)");
    await expect(note.locator("span")).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".selection")).toHaveCount(0);
    await studio.selectLayer(1);
    await expect(note).toHaveCount(0);
    await expect(page.locator(".selection")).toHaveCount(1);
  });
});

test("a notice about undo goes with its file", async ({ studio, page }) => {
  await studio.selectLayer(0);
  await studio.field("gap").fill("21");
  await studio.field("gap").press("Enter");
  await expect.poll(studio.read).toContain("21");
  await studio.writeOutside(studio.read().replace("21", "22"));
  await page.keyboard.press("Control+z");
  const notice = page.getByRole("status", { name: "Undo and redo" });
  await expect(notice).toContainText("cannot be undone");
  await studio.button("New screen").click();
  const dialog = page.getByRole("dialog", { name: "New screen" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("next");
  await dialog.getByRole("button", { name: "Create screen" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(notice).toHaveCount(0);
});

test("Studio follows the system until somebody chooses a theme", async ({
  studio,
}) => {
  const other = await studio.another();
  const html = other.page.locator("html");
  await other.page.emulateMedia({ colorScheme: "light" });
  await expect(html).toHaveAttribute("data-ui-theme", "light");
  await other.page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveAttribute("data-ui-theme", "dark");
  await other.button("Theme").click();
  const group = other.page.getByRole("group", { name: "Studio theme" });
  const item = (name: string) => group.getByRole("menuitemcheckbox", { name });
  await expect(item("System")).toBeChecked();
  await item("Light").click();
  await expect(html).toHaveAttribute("data-ui-theme", "light");
  await other.page.context().close();
});

test("every handle tells how large its panel is", async ({ studio, page }) => {
  await page.getByRole("button", { name: "Code", exact: true }).click();
  await studio.selectLayer(0);
  for (const [name, key] of [
    ["left", "ArrowRight"],
    ["right", "ArrowLeft"],
    ["bottom", "ArrowUp"],
  ]) {
    const handle = page.getByRole("separator", {
      name: `Resize ${name} panel`,
    });
    const values = () =>
      handle.evaluate((e) =>
        ["min", "now", "max"].map((n) =>
          Number(e.getAttribute(`aria-value${n}`)),
        ),
      );
    const [min, now, max] = await values();
    expect(min).toBeGreaterThan(0);
    expect(now).toBeGreaterThanOrEqual(min);
    expect(max).toBeGreaterThanOrEqual(now);
    // Away from the panel makes it larger.
    await handle.press(key);
    await expect.poll(async () => (await values())[1]).toBe(now + 16);
  }
});

test("the tabs keep clear of the button next to them at 200%", async ({
  studio,
  page,
}) => {
  await studio.resize(720, 450);
  const header = page
    .getByRole("region", { name: "Layers and components" })
    .locator("header")
    .first();
  const tab = header.getByRole("tab", { name: "Components" });
  const [text, button] = await Promise.all([
    tab.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().right;
    }),
    header
      .getByRole("button", { name: "Hide left panel" })
      .evaluate((node) => node.getBoundingClientRect().left),
  ]);
  expect(button - text).toBeGreaterThanOrEqual(4);
});

test("nothing scrolls the window sideways", async ({ studio, page }) => {
  await studio.selectLayer(0);
  const handles = ["left", "right"].map((side) =>
    page.getByRole("separator", { name: `Resize ${side} panel` }),
  );
  /** How far each element around the panels goes, as focus on something inside of it can do. */
  const scrolled = () =>
    page.evaluate(() => {
      const { scrollingElement: root, body } = document;
      const shell = [".studio", ".workspace"].map((s) =>
        document.querySelector(s),
      );
      const far = [root, body, ...shell].map((node) => {
        node!.scrollLeft = 100;
        const { scrollLeft } = node!;
        node!.scrollLeft = 0;
        return scrollLeft;
      });
      return [root!.scrollWidth - root!.clientWidth, ...far];
    });
  // The last one is a window of 1440 px at 200 %.
  for (const width of [1024, 1440, 720]) {
    await studio.resize(width, 900);
    for (const key of ["Home", "End"]) {
      for (const handle of handles)
        if (await handle.isVisible()) await handle.press(key);
      await expect
        .poll(scrolled, `${width} px after ${key}`)
        .toEqual([0, 0, 0, 0, 0]);
    }
  }
  await studio.resize(1440, 900);
  for (const name of ["Hide left panel", "Hide right panel"]) {
    await studio.button(name).click();
    await expect.poll(scrolled, name).toEqual([0, 0, 0, 0, 0]);
  }
});
