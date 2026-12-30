import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { expect, test, type Studio } from "./studio";

const css = `.card {
  background: #dddddd;
  padding: 16px 24px; /* room */
}

.row {
  display: flex;
  gap: 20px;
  padding: 20px;
  padding-left: 40px;
}

.wide {
  padding: 30px;
}

@media (min-width: 1px) {
  .wide {
    padding: 36px;
  }
}
`;
const plain = `.tile { padding: 18px; margin: 0 7px }
.themed { padding: calc(var(--ui-space, 4px) * 3) }
`;
const source = `import styles from "./card.module.css";
import "./page.css";

export default function Page() {
  return (
    <main style={{ padding: 24 }}>
      <section className={styles.card}>Card</section>
      <ul className={styles.row}>
        <li>One</li>
        <li>Two</li>
      </ul>
      <ol className={styles.row}>
        <li>Three</li>
      </ol>
      <p className={styles.wide}>Wide</p>
      <p className={styles.card} style={{ padding: 32 }}>
        Own
      </p>
      <p className="tile">Tile</p>
      <p className="themed">Themed</p>
    </main>
  );
}
`;
test.use({ source, files: { "card.module.css": css, "page.css": plain } });

const read = (studio: Studio, name = "card.module.css") =>
  readFileSync(resolve(dirname(studio.file), name), "utf8");
const select = (studio: Studio, text: string) =>
  studio.layers().filter({ hasText: text }).first().click();
/** Drags a region by pixels of the screen, without snapping if `free`, and without letting go. */
async function drag(
  { studio, page }: { studio: Studio; page: Page },
  name: string,
  by: { x?: number; y?: number },
  free = true,
) {
  // It is gone while the change before is being saved.
  let at = { x: 0, y: 0, width: 0, height: 0 };
  const find = async () => (await studio.button(name).boundingBox()) ?? at;
  await expect.poll(async () => (at = await find()).width).toBeGreaterThan(0);
  const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
  const zoom = await page.evaluate(() => {
    const frame = document.querySelector<HTMLElement>(".art iframe")!;
    return frame.getBoundingClientRect().width / frame.offsetWidth;
  });
  if (free) await page.keyboard.down("Control");
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const part of [0.5, 1])
    await page.mouse.move(
      x + (by.x ?? 0) * part * zoom,
      y + (by.y ?? 0) * part * zoom,
      { steps: 4 },
    );
}
async function drop(page: Page) {
  await page.mouse.up();
  await page.keyboard.up("Control");
}
const asks = (page: Page) => page.getByRole("dialog", { name: /^This c/ });

test("a padding that a class says is changed in its rule", async ({
  studio,
  page,
}) => {
  await select(studio, "Card");
  const card = studio.screen().getByText("Card");
  await drag({ studio, page }, "Padding left", { x: 13 });
  await expect(card).toHaveCSS("padding", "16px 37px");
  await expect(page.locator(".pointer-badge")).toContainText("37 · .card");
  expect(read(studio)).toBe(css);
  await drop(page);
  // Another element has the class as well.
  await expect(asks(page)).toContainText("This changes 2 elements");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(card).toHaveCSS("padding", "16px 24px");
  expect(read(studio)).toBe(css);

  await drag({ studio, page }, "Padding left", { x: 13 });
  await drop(page);
  await page.getByRole("button", { name: "Change all 2 elements" }).click();
  await expect
    .poll(() => read(studio))
    .toBe(css.replace("padding: 16px 24px;", "padding: 16px 37px;"));
  await expect(card).toHaveCSS("padding", "16px 37px");
  await expect(card).not.toHaveAttribute("style", /padding/);
  await studio.button("Undo").click();
  await expect.poll(() => read(studio)).toBe(css);
  expect(studio.read()).toBe(source);
});

test("a side and a gap go to the declaration that says them", async ({
  studio,
  page,
}) => {
  await select(studio, "ul");
  await drag({ studio, page }, "Padding left", { x: 9 });
  await drop(page);
  await page.getByRole("button", { name: "Change all 2 elements" }).click();
  const side = css.replace("padding-left: 40px", "padding-left: 49px");
  await expect.poll(() => read(studio)).toBe(side);
  await drag({ studio, page }, "Gap 1", { x: 7 });
  await drop(page);
  await expect
    .poll(() => read(studio))
    .toBe(side.replace("gap: 20px", "gap: 27px"));
  expect(studio.read()).toBe(source);
});

test("an element keeps its class while a changed style sheet comes in", async ({
  studio,
  page,
}) => {
  await select(studio, "ul");
  const list = studio.screen().locator("ul");
  await expect(list).toHaveCSS("display", "flex");
  // The new sheet applies at once, and React draws the screen again only some time after.
  await list.evaluate((node) => {
    const seen = new Set<string>();
    Object.assign(window, { seen });
    const look = () => seen.add(getComputedStyle(node).display);
    new MutationObserver(look).observe(document.head, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  await drag({ studio, page }, "Padding left", { x: 9 });
  await drop(page);
  await page.getByRole("button", { name: "Change all 2 elements" }).click();
  const side = css.replace("padding-left: 40px", "padding-left: 49px");
  await expect.poll(() => read(studio)).toBe(side);
  await expect(list).toHaveCSS("padding-left", "49px");
  await expect(list).not.toHaveAttribute("style", /padding/);
  expect(
    await list.evaluate(() => [
      ...(window as unknown as { seen: Set<string> }).seen,
    ]),
  ).toEqual(["flex"]);
});

test("the element is changed if it says the padding or no editable rule does", async ({
  studio,
  page,
}) => {
  await select(studio, "Own");
  await drag({ studio, page }, "Padding left", { x: 9 });
  await drop(page);
  const own = source.replace("padding: 32", "padding: 41");
  await studio.saved(own);
  await select(studio, "Wide");
  await drag({ studio, page }, "Padding left", { x: 9 });
  await drop(page);
  await expect
    .poll(studio.read)
    .toContain("className={styles.wide} style={{ padding: 45 }}>");
  expect(read(studio)).toBe(css);
});

test("a variable of the theme stays one", async ({ studio, page }) => {
  await select(studio, "Themed");
  await drag({ studio, page }, "Padding left", { x: 4 }, false);
  await drop(page);
  await expect
    .poll(() => read(studio, "page.css"))
    .toBe(plain.replace("* 3)", "* 4)"));
  expect(studio.read()).toBe(source);
});

test("the inspector shows what a class says, and changes it there", async ({
  studio,
  page,
}) => {
  const field = (name: string) =>
    page.getByRole("spinbutton", { name, exact: true });
  await select(studio, "Tile");
  await expect(field("Padding")).toHaveValue("18");
  await expect(field("Margin")).toHaveValue("0 7px");
  await expect(page.getByRole("img", { name: "From .tile" })).toHaveCount(2);
  const display = page.getByRole("combobox", {
    name: "Display",
    exact: true,
  });
  await expect(display).toContainText("block");
  // A step starts from what is shown.
  await field("Padding").press("ArrowUp");
  await field("Padding").press("Enter");
  // A file of the repository has the word, so others could have the class.
  await page.getByRole("button", { name: "Change .tile" }).click();
  await expect
    .poll(() => read(studio, "page.css"))
    .toBe(plain.replace("18px", "19px"));
  expect(studio.read()).toBe(source);
  await select(studio, "ul");
  await expect(display).toContainText("flex");
  await expect(field("Padding")).toHaveValue("20");
  await expect(field("Padding left")).toHaveValue("40");
  // What the class does not say is grey.
  await expect(field("Margin")).toHaveAttribute("placeholder", "14 0");
});
