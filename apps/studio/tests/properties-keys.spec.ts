import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { board } from "./board";
import { expect, test, type Studio } from "./studio";

const css = `.card {
  padding: 5px;
  border-radius: 6px;
  margin: 0 0 12px;
  color: red !important;
}
`;
const source = `import styles from "./card.module.css";

export default function Page() {
  return (
    <main>
      <section className={styles.card}>Card</section>
    </main>
  );
}
`;
/** What has the keyboard, by the name that a screen reader says. */
const focused = (studio: Studio) =>
  studio.page.evaluate(
    () => document.activeElement?.getAttribute("aria-label") ?? "",
  );

test.describe("a style sheet", () => {
  test.use({ source, files: { "card.module.css": css } });
  const read = (studio: Studio) =>
    readFileSync(resolve(dirname(studio.file), "card.module.css"), "utf8");

  test("Tab goes from one value to the next, and typing is never a shortcut", async ({
    studio,
    page,
  }) => {
    await studio.layers().filter({ hasText: "section" }).first().click();
    const section = page.getByRole("region", { name: "Style sheet" });
    const field = (name: string) =>
      section.getByRole("textbox", { name: `${name} of .card` });
    // Nothing can be typed until its uses are counted.
    await expect(field("padding")).toBeEditable();
    await field("padding").click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("8");
    await page.keyboard.press("Tab");
    await page.keyboard.type("9px");
    await page.keyboard.press("Tab");
    await page.keyboard.type("4*3");
    await page.keyboard.press("Shift+Tab");
    await expect(field("border-radius")).toBeFocused();
    const typed = css
      .replace("padding: 5px", "padding: 8px")
      .replace("border-radius: 6px", "border-radius: 9px")
      .replace("margin: 0 0 12px", "margin: 12px");
    await expect.poll(() => read(studio)).toBe(typed);

    // Its buttons are there for the arrow keys.
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowRight");
    expect(await focused(studio)).toBe("Reset border-radius");
    await page.keyboard.type("p?t9");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("radio", { name: "Design" })).toBeChecked();
    await page.keyboard.press("ArrowLeft");
    await expect(field("border-radius")).toBeFocused();
    expect(read(studio)).toBe(typed);
    expect(studio.read()).toBe(source);
  });

  test("a value that CSS does not know is refused, and a locked one says why", async ({
    studio,
    page,
  }) => {
    await studio.layers().filter({ hasText: "section" }).first().click();
    const section = page.getByRole("region", { name: "Style sheet" });
    const padding = section.getByRole("textbox", { name: "padding of .card" });
    await expect(padding).toBeEditable();
    await padding.fill("1em auto");
    await padding.press("Enter");
    await expect(section.getByRole("alert")).toContainText("Use a length");
    expect(read(studio)).toBe(css);
    await expect(section).toContainText("Marked as important.");
  });
});

test.describe("properties", () => {
  test.use({ source: board() });
  test("Tab skips the unit, and the buttons of a field come with the arrow keys", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(1);
    const gap = studio.field("gap");
    await gap.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("12");
    await page.keyboard.press("Tab");
    await studio.saved(board().replace("gap={8}", "gap={12}"));
    const isButton = () =>
      page.evaluate(
        () =>
          document.activeElement instanceof HTMLButtonElement &&
          !document.activeElement.matches("[aria-haspopup=listbox]"),
      );
    expect(await focused(studio)).not.toBe("Gap");
    expect(await isButton()).toBe(false);
    await page.keyboard.press("Shift+Tab");
    await expect(gap).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    expect(await focused(studio)).toBe("Reset Gap");
    await page.keyboard.press("ArrowRight");
    expect(await focused(studio)).toBe("Gap unit");
    await page.keyboard.press("Tab");
    expect(await isButton()).toBe(false);
  });
});
