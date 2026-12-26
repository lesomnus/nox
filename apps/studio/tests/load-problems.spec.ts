import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test } from "./studio";

const good = `import { Stack, Text } from "@lesomnus/nox";
import { title } from "./words";

export default () => <Stack gap={8}><Text>{title}</Text></Stack>;
`;
// Vite leaves out an import that nothing uses.
const wrong = good
  .replace("import { title }", "import { title, subtitle }")
  .replace("{title}<", "{title}{subtitle}<");

// Vite logs the wrong import as well.
test.use({ logs: /^\[vite\]/ });
test("an import that does not exist is named with its file and line", async ({
  studio,
  page,
}) => {
  const words = join(dirname(studio.file), "words.tsx");
  writeFileSync(words, `export const title = "Hello";\n`);
  studio.write(good);
  await expect(studio.node(1)).toHaveText("Hello");

  studio.write(wrong);
  const notice = page.locator(".problem-notice");
  await expect(notice).toContainText(
    "“./words” has no export “subtitle”. profile.tsx imports it.",
  );
  await expect(notice).toContainText("Line 2");
  await expect(notice).toContainText("shows the last version that worked");
  await expect(studio.node(1)).toHaveText("Hello");

  studio.write(
    good
      .replace("Stack, Text", "Stack, Text, Buton")
      .replace("</Stack>", "<Buton /></Stack>"),
  );
  await expect(notice).toContainText("“@lesomnus/nox” has no export “Buton”");
  await expect(notice).toContainText("Line 1");

  // In a file that the screen imports.
  writeFileSync(
    words,
    `\nimport { missing } from "./more";\nexport const title = missing;\n`,
  );
  writeFileSync(
    join(dirname(studio.file), "more.tsx"),
    `export const other = "";\n`,
  );
  studio.write(good.replace("gap={8}", "gap={12}"));
  await expect(notice).toContainText(
    "“./more” has no export “missing”. words.tsx imports it in line 2.",
  );

  writeFileSync(words, `export const title = "Again";\n`);
  studio.write(good);
  await expect(studio.node(1)).toHaveText("Again");
  await expect(notice).toHaveCount(0);
});

test("a screen that opens with a wrong import says so, and recovers", async ({
  studio,
  page,
}) => {
  writeFileSync(
    join(dirname(studio.file), "words.tsx"),
    `export const title = "Hello";\n`,
  );
  studio.write(wrong);
  const notice = page.locator(".problem-notice");
  await expect(notice).toContainText("no export “subtitle”");
  await page.reload();
  await expect(notice).toContainText("no export “subtitle”", {
    timeout: 20_000,
  });
  await expect(notice).toContainText("Line 2");
  await expect(notice).toContainText("could not be shown yet");
  studio.write(good);
  await expect(studio.node(1)).toHaveText("Hello", { timeout: 20_000 });
  await expect(notice).toHaveCount(0);
});
