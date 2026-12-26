import type { Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { expect, test, type Studio } from "./studio";

const css = `.card {
  color: #333333; /* ink */
  padding: 8px;
  border-radius: 4px;
  transition: color 0.2s;

  &:hover {
    color: red;
  }
}

@media (max-width: 200px) {
  .card {
    padding: 2px;
  }
}

.row {
  gap: 4px;
}
`;
const source = `import styles from "./card.module.css";

export default function Page() {
  return (
    <main style={{ padding: 24 }}>
      <section className={styles.card}>Card</section>
      <p className={styles.row}>One</p>
      <p className={styles.row}>Two</p>
    </main>
  );
}
`;
test.use({ source, files: { "card.module.css": css } });

const sheetOf = (studio: Studio) =>
  resolve(dirname(studio.file), "card.module.css");
const readCss = (studio: Studio) => readFileSync(sheetOf(studio), "utf8");
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const select = (studio: Studio, text: string) =>
  studio.layers().filter({ hasText: text }).first().click();

test("the rules of a class are edited in its style sheet", async ({
  studio,
  page,
}) => {
  await select(studio, "section");
  const section = page.getByRole("region", { name: "Style sheet" });
  const radius = section.getByRole("textbox", { name: "border-radius of" });
  await expect(radius).toHaveValue("4px");
  // What counts only sometimes and what has no control says why it is locked.
  await expect(section.getByRole("group", { name: "&:hover" })).toContainText(
    "Inside .card",
  );
  await expect(section).toContainText("Inside @media (max-width: 200px)");
  await expect(
    section.getByRole("button", { name: /^transition color 0\.2s/ }),
  ).toBeVisible();
  await radius.scrollIntoViewIfNeeded();
  await shot(page, "sheet");

  const card = studio.screen().getByText("Card");
  await radius.fill("12");
  // Before it is saved.
  await expect(card).toHaveCSS("border-radius", "12px");
  await radius.press("Enter");
  const rounded = css.replace("border-radius: 4px", "border-radius: 12px");
  await expect.poll(() => readCss(studio)).toBe(rounded);
  await expect(radius).toHaveValue("12px");
  await page.waitForTimeout(1000);
  await expect(card).toHaveCSS("border-radius", "12px");
  await expect(card).not.toHaveAttribute("style", /radius/);

  await section.getByRole("button", { name: "Add gap to .card" }).click();
  const gap = section.getByRole("textbox", { name: "gap of .card" });
  await gap.fill("6");
  await gap.press("Enter");
  const spaced = rounded.replace(
    "transition: color 0.2s;\n",
    "transition: color 0.2s;\n  gap: 6px;\n",
  );
  await expect.poll(() => readCss(studio)).toBe(spaced);

  const color = section
    .getByRole("textbox", { name: "color of .card" })
    .first();
  await color.fill("nothing");
  await color.press("Enter");
  await expect(section.getByRole("alert")).toContainText("Use a color");
  await color.press("Escape");
  expect(readCss(studio)).toBe(spaced);

  // They are steps of the open screen.
  await expect(studio.button("Undo")).toBeEnabled();
  await studio.button("Undo").click();
  await expect.poll(() => readCss(studio)).toBe(rounded);
  await studio.button("Undo").click();
  await expect.poll(() => readCss(studio)).toBe(css);
  await expect(card).toHaveCSS("border-radius", "4px");
  await studio.button("Redo").click();
  await expect.poll(() => readCss(studio)).toBe(rounded);
  expect(studio.read()).toBe(source);
});

test("a class that others have says so, and opens in the code", async ({
  studio,
  page,
}) => {
  await select(studio, "One");
  const section = page.getByRole("region", { name: "Style sheet" });
  await expect(section.getByRole("note")).toContainText(
    ".row is used by 2 elements",
  );
  await section.getByRole("button", { name: "Open .row in code" }).click();
  const code = page.getByLabel(/^Source of .*card\.module\.css$/);
  await expect(code.locator('[data-selected="true"]')).toHaveText(/\.row \{/);
  await shot(page, "sheet-code");
  // What another program saves shows at once.
  writeFileSync(sheetOf(studio), css.replace("gap: 4px", "gap: 9px"));
  await expect(
    section.getByRole("textbox", { name: "gap of .row" }),
  ).toHaveValue("9px");
  await page.getByRole("button", { name: "Back to the screen" }).click();
  await expect(page.getByLabel(/^Source of .*profile\.tsx$/)).toBeVisible();
});

test("typing a value goes on while another window edits the style sheet", async ({
  studio,
  page,
}) => {
  test.setTimeout(180_000);
  const field = (page: Page, name: string) =>
    page.getByRole("textbox", { name, exact: true }).first();
  const other = await studio.another();
  await select(other, "One");
  await select(studio, "section");
  const radius = field(page, "border-radius of .card");
  await radius.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("244");
  await field(other.page, "gap of .row").fill("9");
  await field(other.page, "gap of .row").press("Enter");
  const spaced = css.replace("gap: 4px", "gap: 9px");
  await expect.poll(() => readCss(studio)).toBe(spaced);
  await page.waitForTimeout(800);
  await expect(radius).toBeFocused();
  await expect(radius).toHaveValue("244");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  const both = spaced.replace("border-radius: 4px", "border-radius: 24px");
  await expect.poll(() => readCss(studio)).toBe(both);
  // Everybody undoes their own.
  await other.button("Undo").click();
  await expect
    .poll(() => readCss(studio))
    .toBe(both.replace("gap: 9px", "gap: 4px"));
  expect(studio.read()).toBe(source);
  await other.page.context().close();
});
