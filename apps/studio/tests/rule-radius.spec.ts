import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { expect, test, type Studio } from "./studio";

const css = `.card {
  background: #dddddd; /* paper */
  height: 100px;
  border-radius: 4px; /* soft */
}

.row {
  height: 100px;
  border-top-left-radius: 6px;
  border-radius: 10px;
  border-bottom-right-radius: 2px;
}

.wide {
  height: 100px;
  border-radius: 3px;
}

@media (min-width: 1px) {
  .wide {
    border-radius: 7px;
  }
}
`;
const plain = `.round-tile { height: 100px; border-radius: var(--ui-pin-input-radius) }\n`;
const source = `import styles from "./card.module.css";
import "./page.css";

export default function Page() {
  return (
    <main style={{ padding: 24 }}>
      <section className={styles.card}>Card</section>
      <p className={styles.row}>One</p>
      <p className={styles.row}>Two</p>
      <p className={styles.wide}>Wide</p>
      <p className={styles.card} style={{ borderRadius: 8 }}>
        Own
      </p>
      <p className="round-tile">Tile</p>
    </main>
  );
}
`;
test.use({ source, files: { "card.module.css": css, "page.css": plain } });

const read = (studio: Studio, name = "card.module.css") =>
  readFileSync(resolve(dirname(studio.file), name), "utf8");
const select = (studio: Studio, text: string) =>
  studio.layers().filter({ hasText: text }).first().click();
const drag = async (
  { studio, page }: { studio: Studio; page: Page },
  by: number,
  corner = "top left",
) => {
  const handle = studio.button(`Radius ${corner}`);
  // It goes away for a moment after its rule changed, until the new one is known.
  let at = { x: 0, y: 0, width: 0, height: 0 };
  await expect(async () => {
    await handle.hover({ timeout: 1000 });
    at = (await handle.boundingBox())!;
    expect(at).not.toBeNull();
  }).toPass();
  const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
  const { zoom } = await page.evaluate(() => {
    const frame = document.querySelector<HTMLElement>(".art iframe")!;
    return {
      zoom: frame.getBoundingClientRect().width / frame.offsetWidth,
    };
  });
  const sign = corner.endsWith("right") ? -1 : 1;
  const down = corner.startsWith("bottom") ? -1 : 1;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const part of [0.5, 1])
    await page.mouse.move(
      x + by * part * zoom * sign,
      y + by * part * zoom * down,
      { steps: 4 },
    );
};
const asks = (page: Page) => page.getByRole("dialog", { name: /^This c/ });

test("a handle changes the rule that rounds the element", async ({
  studio,
  page,
}) => {
  await studio.writeOutside(
    source.replace("className={styles.card} style", "style"),
  );
  const alone = studio.read();
  await select(studio, "Card");
  const card = studio.screen().getByText("Card");
  await drag({ studio, page }, 16);
  await expect(card).toHaveCSS("border-radius", "20px");
  await expect(page.locator(".pointer-badge")).toContainText(".card");
  expect(read(studio)).toBe(css);
  await page.mouse.up();
  const round = css.replace("border-radius: 4px;", "border-radius: 20px;");
  await expect.poll(() => read(studio)).toBe(round);
  await expect(card).not.toHaveAttribute("style", /radius/);
  await expect(card).toHaveCSS("border-radius", "20px");
  // One corner, right after the other change.
  await page.keyboard.down("Alt");
  await drag({ studio, page }, -20);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  const cut = css.replace("border-radius: 4px;", "border-radius: 0 20px 20px;");
  await expect.poll(() => read(studio)).toBe(cut);
  await drag({ studio, page }, 10, "top right");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(card).toHaveCSS("border-radius", "0px 20px 20px");
  await studio.button("Undo").click();
  await expect.poll(() => read(studio)).toBe(round);
  await studio.button("Undo").click();
  await expect.poll(() => read(studio)).toBe(css);
  expect(studio.read()).toBe(alone);
});

test("a rule that others have asks once", async ({ studio, page }) => {
  await select(studio, "One");
  const [one, two] = ["One", "Two"].map((t) => studio.screen().getByText(t));
  await drag({ studio, page }, 10);
  await page.mouse.up();
  await expect(asks(page)).toContainText("This changes 2 elements");
  await expect(asks(page)).toContainText(".row is used by 2 elements");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(asks(page)).toHaveCount(0);
  await expect(one).toHaveCSS("border-radius", "10px 10px 2px");
  expect(read(studio)).toBe(css);

  await drag({ studio, page }, 10);
  await page.mouse.up();
  await page.getByRole("button", { name: "Change all 2 elements" }).click();
  // All corners are the same now, also those with a declaration of their own.
  const round = css
    .replace("  border-top-left-radius: 6px;\n", "")
    .replace("border-radius: 10px", "border-radius: 20px")
    .replace("  border-bottom-right-radius: 2px;\n", "");
  await expect.poll(() => read(studio)).toBe(round);
  await expect(two).toHaveCSS("border-radius", "20px");
  await drag({ studio, page }, 4);
  await page.mouse.up();
  await expect
    .poll(() => read(studio))
    .toBe(round.replace("border-radius: 20px", "border-radius: 24px"));
  await expect(asks(page)).toHaveCount(0);
  expect(studio.read()).toBe(source);
});

test("a corner with a declaration of its own keeps it", async ({
  studio,
  page,
}) => {
  await select(studio, "One");
  await page.keyboard.down("Alt");
  await drag({ studio, page }, 10, "bottom right");
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await page.getByRole("button", { name: "Change all 2 elements" }).click();
  await expect
    .poll(() => read(studio))
    .toBe(css.replace("right-radius: 2px", "right-radius: 12px"));
});

test("a variable of the theme in plain CSS stays one", async ({
  studio,
  page,
}) => {
  await select(studio, "Tile");
  // Nothing is written before the elements of the whole project are counted.
  await expect(page.getByRole("region", { name: "Style sheet" })).toContainText(
    "used by 1 element",
    { timeout: 60_000 },
  );
  await drag({ studio, page }, 12);
  await page.mouse.up();
  await expect.poll(() => read(studio, "page.css")).not.toBe(plain);
  expect(read(studio, "page.css")).toMatch(
    /^\.round-tile \{ height: 100px; border-radius: var\(--ui-(section|dialog)-radius\) \}\n$/,
  );
  expect(studio.read()).toBe(source);
});

test("the element is changed if it says the radius or no editable rule does", async ({
  studio,
  page,
}) => {
  await select(studio, "Own");
  await drag({ studio, page }, 10);
  await page.mouse.up();
  const own = source.replace("borderRadius: 8", "borderRadius: 18");
  await studio.saved(own);
  // A rule for a width decides here, which the handles do not change. It has no edge, so no handles.
  await select(studio, "Wide");
  await expect(studio.selection()).toHaveCount(1);
  await expect(
    page
      .getByRole("region", { name: "Style sheet" })
      .getByRole("textbox", { name: /^border-radius of .* \d+px/ }),
  ).toBeEditable();
  await expect(studio.button("Radius top left")).toHaveCount(0);
  expect(read(studio)).toBe(css);
});
