import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { check } from "prettier";
import { expect, test, type Studio } from "./studio";

// What a style sheet says for some widths or states only, next to a value that wins over it.
const css = `.card {
  padding: 18px;
}
.card:hover {
  color: red;
}
@media (min-width: 768px) {
  .card {
    padding: 32px;
  }
}
`;
const source = `import { Stack } from "@lesomnus/nox";
import styles from "./card.module.css";

export default function Page() {
  return (
    <main>
      <section className={styles.card}>Card</section>
      <Stack gap={4} className={styles.card}>
        Stack
      </Stack>
    </main>
  );
}
`;
test.use({ source, files: { "card.module.css": css } });

const sheetOf = (studio: Studio) =>
  resolve(dirname(studio.file), "card.module.css");
const readCss = (studio: Studio) => readFileSync(sheetOf(studio), "utf8");
const select = (studio: Studio, text: string) =>
  studio.layers().filter({ hasText: text }).first().click();
const widen = (page: Page, width: string) =>
  page
    .getByRole("radiogroup", { name: "Frame width" })
    .first()
    .getByRole("radio", { name: width })
    .click();
const notes = (page: Page) => page.locator(".field-conditions");
const where = (page: Page, label = "padding") =>
  page.getByRole("combobox", { name: `Where the ${label} counts` });

test("a value that wins over a rule can go below its width", async ({
  studio,
  page,
}) => {
  await widen(page, "320");
  await select(studio, "section");
  await expect(notes(page).first()).toHaveText(
    "Also 32px from 768px up, by .card",
  );
  await expect(notes(page).filter({ hasText: "on hover" })).toContainText(
    "#ff0000 on hover, by .card",
  );
  await studio.field("padding").fill("12");
  await studio.field("padding").press("Enter");
  await expect(notes(page).first()).toContainText(
    "Overrides 32px from 768px up, by .card",
  );
  const card = studio.screen().getByText("Card");
  await widen(page, "960");
  await expect(card).toHaveCSS("padding-top", "12px");
  await expect(where(page)).toBeVisible();

  await where(page).scrollIntoViewIfNeeded();
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/conditions.png` });
  await where(page).click();
  await expect(page.getByRole("option")).toHaveText([
    "Only below 768px",
    "At every width",
  ]);
  await page.getByRole("option", { name: "Only below 768px" }).click();
  // Two elements have the class.
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Change/ })
    .click();
  await expect
    .poll(() => readCss(studio))
    .toBe(css.replace("padding: 18px", "padding: 12px"));
  await studio.saved(source);
  await expect(card).toHaveCSS("padding-top", "32px");
  await expect(notes(page).first()).toHaveText(
    "32px only from 768px up, by .card",
  );
  await widen(page, "320");
  await expect(card).toHaveCSS("padding-top", "12px");
  expect(await check(readCss(studio), { parser: "css" })).toBe(true);
});

test("what overrides a rule is there to tidy, for the assistant", async ({
  studio,
  page,
}) => {
  await select(studio, "section");
  await studio.field("padding").fill("12");
  await studio.field("padding").press("Enter");
  await expect(where(page)).toBeVisible();
  const tidy = page.getByRole("region", { name: "Tidy" });
  await tidy.getByRole("button", { name: /^Tidy · 1$/ }).click();
  await expect(tidy).toContainText(
    "It wins over .card, which says 32px from 768px up.",
  );
  await expect(tidy.getByRole("button", { name: /^Apply/ })).toHaveCount(0);
});
