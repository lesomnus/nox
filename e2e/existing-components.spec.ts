import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { compare, read, write, type Stories } from "./baseline/format";
import {
  measure,
  onlySystemFont,
  openStory,
  steady,
  systemFonts,
  themeValues,
  withOnlySystemFont,
} from "./baseline/measure";

/*
 * Existing components look the same as in the commit that `baseline/commit.txt` names. The files
 * next to it have the box and the styles of every element of their stories. They hold no pixels,
 * and the browser sees no font of the machine, so another machine gives the same result. `npm run baseline:record` writes them.
 */
const directory = resolve("e2e/baseline/stories");
const recording = !!process.env.NOX_BASELINE;
const storybook = process.env.NOX_STORYBOOK ?? "storybook-static";

type Entry = { id: string; type: string; title: string };
const entries: Entry[] = existsSync(resolve(storybook, "index.json"))
  ? Object.values<Entry>(
      JSON.parse(readFileSync(resolve(storybook, "index.json"), "utf8"))
        .entries,
    ).filter(({ type }) => type === "story")
  : [];

// A new component has no baseline until somebody records one.
const titles = [...new Set(entries.map(({ title }) => title))];
const fileOf = (title: string) =>
  resolve(directory, `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.txt`);

// Lets several workers and both shards of CI take part.
test.describe.configure({ mode: "parallel" });

test.use({
  launchOptions: ({ launchOptions }, use) =>
    use(withOnlySystemFont(launchOptions)),
});

test("the browser sees no font of the machine", async ({ page }) => {
  await page.setContent(`
    <input value="input"><textarea>textarea</textarea><select><option>select</select>
    <button>button</button><code>code</code><p>plain, 한국어, 漢字, → ✓</p>
    <p style="font-family: system-ui">system-ui</p>
    <p style="font-family: sans-serif">sans-serif</p>
    <p style="font-family: 'DejaVu Sans', 'Liberation Sans'">by name</p>
  `);
  expect(await systemFonts(page)).toEqual([onlySystemFont]);
});

test("every recorded component still has stories", () => {
  test.skip(recording);
  expect(titles, "Run npm run build-storybook first").not.toEqual([]);
  const files = titles.map((title) => basename(fileOf(title)));
  expect(files).toEqual(expect.arrayContaining(readdirSync(directory)));
});

for (const title of titles) {
  const file = fileOf(title);
  if (!recording && !existsSync(file)) continue;
  test(`${title} looks as before`, async ({ page }) => {
    const ids = entries.filter((e) => e.title === title).map((e) => e.id);
    test.setTimeout(30_000 + ids.length * 10_000);
    const before = recording ? undefined : read(readFileSync(file, "utf8"));
    await steady(page);
    const now: Stories = new Map();
    for (const id of ids) {
      if (before && !before.has(id)) continue;
      await openStory(page, id);
      now.set(id, await measure(page));
    }
    if (before) expect(compare(before, now)).toEqual([]);
    else {
      mkdirSync(directory, { recursive: true });
      writeFileSync(file, write(now));
    }
  });
}

for (const theme of ["dark", "light"] as const)
  test(`the ${theme} theme has the same values`, async ({ page }) => {
    const file = resolve(directory, `../theme-${theme}.json`);
    await steady(page);
    await openStory(page, entries[0].id);
    const now = await themeValues(page, theme);
    if (recording) writeFileSync(file, `${JSON.stringify(now, null, 2)}\n`);
    // A new token is fine. One that is gone or has another value is not.
    else expect(now).toMatchObject(JSON.parse(readFileSync(file, "utf8")));
  });
