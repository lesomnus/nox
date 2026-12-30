import { copyFileSync, readFileSync, rmSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";
import { expect, profile, Studio, test } from "./studio";

// Every other file loads the page again.
test.describe.configure({ timeout: 180_000 });
const copy = "apps/studio/.screen-second.tsx";
test.afterEach(() => rmSync(copy, { force: true }));

/** Two files with the same screen, and what this window does with them. */
function twoFiles(studio: Studio) {
  const { page } = studio;
  copyFileSync(studio.file, copy);
  const second = new Studio(page, studio.url, copy);
  const showing = async (path: string) => {
    await expect(page.locator(".save-state")).toContainText(
      `Saved to ${basename(path)}`,
      { timeout: 20_000 },
    );
    await studio.loaded();
  };
  return {
    second,
    showing,
    async open(path: string) {
      await page.keyboard.press("Control+o");
      const find = page.getByRole("combobox", { name: "Find a file" });
      await find.fill(relative(".", path));
      await find.press("Enter");
      await showing(path);
    },
    async width(value: number) {
      await studio.selectLayer(0);
      await studio.field("width").fill(String(value));
      await studio.field("width").press("Enter");
    },
    notice: page.getByRole("status", { name: "Undo and redo" }),
  };
}
const at = (value: number) =>
  profile.replace("width={420}", `width={${value}}`);

test("undo and redo stay in the open file and only offer the others", async ({
  studio,
  page,
}) => {
  const { second, open, showing, width, notice } = twoFiles(studio);
  await width(430);
  await studio.saved(at(430));
  await open(copy);
  await width(440);
  await second.saved(at(440));
  await open(studio.file);

  // The step in the other file is newer, but this is the one that somebody sees.
  await page.keyboard.press("Control+z");
  await studio.saved(profile);
  await expect(notice).toHaveCount(0);
  // As a key that is held down does.
  for (let i = 0; i < 4; i++) await page.keyboard.press("Control+z");
  await expect(notice).toContainText("Nothing more to undo in this file");
  await expect(notice).toContainText(
    "“Set width on Stack” in .screen-second.tsx",
  );
  expect(second.read()).toBe(at(440));
  // Forward again, and what was offered is over.
  await page.keyboard.press("Control+Shift+z");
  await studio.saved(at(430));
  await expect(notice).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await page.keyboard.press("Control+z");
  await studio.saved(profile);
  expect(second.read()).toBe(at(440));

  await page.keyboard.press("Control+z");
  await notice
    .getByRole("button", { name: "Open .screen-second.tsx and undo" })
    .click();
  await showing(copy);
  await second.saved(profile);
  await expect(studio.node(0)).toHaveCSS("width", "420px");
  // The other way around. The first file has the older step to redo.
  await page.keyboard.press("Control+Shift+z");
  await second.saved(at(440));
  await page.keyboard.press("Control+Shift+z");
  await expect(notice).toContainText("Nothing more to redo in this file");
  await notice.getByRole("button", { name: "Dismiss" }).click();
  await expect(notice).toHaveCount(0);
  expect(studio.read()).toBe(profile);
});

test("undo stops at a save from outside and says so", async ({
  studio,
  page,
}) => {
  const { second, open, width, notice } = twoFiles(studio);
  await width(430);
  await studio.saved(at(430));
  await open(copy);
  await width(440);
  await second.saved(at(440));
  // As a formatter does.
  const formatted = at(440) + "\n";
  second.write(formatted);
  await expect(page.locator(".studio-status > p[role=status]")).toContainText(
    "changed on disk",
  );
  await page.locator(".studio-status").click();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
  await expect(notice).toContainText("“Set width on Stack” cannot be undone");
  await expect(notice).toContainText(
    ".screen-second.tsx was saved outside Studio since",
  );
  await expect(notice.getByRole("button")).toHaveCount(1);
  // It has nothing to offer, so nobody has to put it away. History still says it.
  await expect(notice).toHaveCount(0, { timeout: 15_000 });
  expect(second.read()).toBe(formatted);
  expect(studio.read()).toBe(at(430));
  // A later step is there again, and the notice is over.
  await width(450);
  await expect.poll(second.read).toBe(at(450) + "\n");
  await expect(notice).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect.poll(second.read).toBe(formatted);
  expect(studio.read()).toBe(at(430));
});

const css = `.card {
  gap: 8px;
}
`;
const styled = `import { Stack } from "@lesomnus/nox";
import styles from "./card.module.css";

export default function Page() {
  return (
    <Stack gap={8}>
      <p>Alpha</p>
      <section className={styles.card}>Card</section>
    </Stack>
  );
}
`;
test.describe("a screen with a style sheet", () => {
  test.use({ source: styled, files: { "card.module.css": css } });
  const without = styled.replace("      <p>Alpha</p>\n", "");
  const undo = "Control+z";
  const redo = "Control+Shift+z";

  test("is one history, which a later edit goes on with", async ({
    studio,
    page,
  }) => {
    const sheet = () =>
      readFileSync(resolve(dirname(studio.file), "card.module.css"), "utf8");
    const redoing = page.getByRole("button", { name: "Redo", exact: true });
    const remove = async () => {
      await studio.layers().filter({ hasText: "p" }).first().click();
      await page.keyboard.press("Delete");
      await studio.saved(without);
    };
    const gap = async (value: number) => {
      await studio.layers().filter({ hasText: "section" }).first().click();
      const field = page
        .getByRole("region", { name: "Style sheet" })
        .getByRole("textbox", { name: "gap of" });
      await field.fill(String(value));
      await field.press("Enter");
      await expect.poll(sheet).toContain(`gap: ${value}px`);
    };

    // What was undone last comes back first, whichever file it is in.
    await remove();
    await gap(12);
    await page.keyboard.press(undo);
    await expect.poll(sheet).toBe(css);
    expect(studio.read()).toBe(without);
    await page.keyboard.press(undo);
    await studio.saved(styled);
    await page.keyboard.press(redo);
    await studio.saved(without);
    expect(sheet()).toBe(css);
    await page.keyboard.press(redo);
    await expect.poll(sheet).toContain("gap: 12px");
    await page.keyboard.press(undo);
    await page.keyboard.press(undo);
    await studio.saved(styled);

    // The edit of the sheet comes after the one that was undone, which is over then.
    await gap(16);
    await expect(redoing).toBeDisabled();
    await page.keyboard.press(undo);
    await expect.poll(sheet).toBe(css);
    await page.keyboard.press(redo);
    await expect.poll(sheet).toContain("gap: 16px");
    await expect(redoing).toBeDisabled();
    expect(studio.read()).toBe(styled);

    // The other way around.
    await page.keyboard.press(undo);
    await expect.poll(sheet).toBe(css);
    await remove();
    await expect(redoing).toBeDisabled();
    await page.keyboard.press(undo);
    await studio.saved(styled);
    await page.keyboard.press(redo);
    await studio.saved(without);
    await expect(redoing).toBeDisabled();
    expect(sheet()).toBe(css);
  });
});
