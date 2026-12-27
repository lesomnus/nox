import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { shoot } from "./replay";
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
test.use({ logs: /^\[vite\]|status of 500.*words\.tsx/ });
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

test("a file that the screen imports can be what is wrong", async ({
  studio,
  page,
}) => {
  const words = join(dirname(studio.file), "words.tsx");
  writeFileSync(words, `export const title = "Hello";\n`);
  studio.write(good);
  await expect(studio.node(1)).toHaveText("Hello");

  // The screen itself stays the same.
  writeFileSync(words, `export const heading = "Hello";\n`);
  const notice = page.locator(".problem-notice");
  await expect(notice).toContainText(
    "“./words” has no export “title”. profile.tsx imports it.",
  );
  await page.getByRole("button", { name: /Issues/ }).click();
  await expect(page.locator(".issues, .issues-panel").first()).toContainText(
    "no export “title”",
  );
  writeFileSync(words, `export const title = "Again";\n`);
  await expect(studio.node(1)).toHaveText("Again");
  await expect(notice).toHaveCount(0);

  writeFileSync(words, `export const title = "Broken;\n`);
  await expect(notice).toContainText("words.tsx");
  writeFileSync(words, `export const title = "Works";\n`);
  await expect(studio.node(1)).toHaveText("Works");
  await expect(notice).toHaveCount(0);
});

test("a file that is saved again at once is shown as it is in the end", async ({
  studio,
  page,
}) => {
  const words = join(dirname(studio.file), "words.tsx");
  writeFileSync(words, `export const title = "Hello";\n`);
  studio.write(good);
  await expect(studio.node(1)).toHaveText("Hello");

  // Such as by a formatter, once the page has the version before it.
  const saveAgain = async (first: string, second: string) => {
    const served = page.waitForResponse(/words\.tsx\?t=/);
    writeFileSync(words, first);
    await served;
    writeFileSync(words, second);
  };
  const notice = page.locator(".problem-notice");
  for (const n of [1, 2, 3]) {
    await saveAgain(
      `export const title = "Saved ${n}";\n`,
      `export const title = "Formatted ${n}";\n`,
    );
    await expect(studio.node(1)).toHaveText(`Formatted ${n}`);
  }
  await saveAgain(
    `export const title = "Fine";\n`,
    `export const title = "Broken;\n`,
  );
  await expect(notice).toContainText("words.tsx");
});

test("a problem stays when the version before it is shown once more", async ({
  studio,
  page,
}) => {
  const words = join(dirname(studio.file), "words.tsx");
  writeFileSync(words, `export const title = "Hello";\n`);
  studio.write(good);
  await expect(studio.node(1)).toHaveText("Hello");
  writeFileSync(words, `export const heading = "Hello";\n`);
  const notice = page.locator(".problem-notice");
  await expect(notice).toContainText("has no export “title”");

  // What Studio reports to the edit server from here on.
  const reports: number[] = [];
  page.on("request", (request) => {
    const text = request.postData();
    if (!text?.includes('"preview.report"')) return;
    reports.push(JSON.parse(text).params.diagnostics.length);
  });
  await notice.getByRole("button", { name: "Try again" }).click();
  // The page answers in order, so the version was shown when it has a later change.
  writeFileSync(words, `export const other = "Hello";\n`);
  await expect.poll(() => reports.length).toBeGreaterThan(0);
  expect(reports).not.toContain(0);
  await expect(notice).toContainText("has no export “title”");

  writeFileSync(words, `export const title = "Again";\n`);
  await expect(studio.node(1)).toHaveText("Again");
  await expect(notice).toHaveCount(0);
});

test.describe("an agent", () => {
  test.use({
    agent: "scripted",
    source: good.replace("{title}", "Hi").replace(/.*words.*\n/, ""),
  });

  test("hears that its draft cannot be loaded, and so does the person", async ({
    studio,
    page,
  }) => {
    writeFileSync(
      join(dirname(studio.file), "words.tsx"),
      `export const title = "Hello";\n`,
    );
    await studio.selectLayer(0);
    await page.keyboard.press("Control+j");
    const input = page.getByRole("textbox", { name: "Request" });
    await input.fill("Add a button that does not exist");
    await input.press("Enter");
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    await page.getByRole("button", { name: "Run code" }).click();
    const log = page.getByRole("log", { name: "Conversation" });
    await expect(log).toContainText(
      "The preview says: “./words” has no export “Buton”.",
      { timeout: 20_000 },
    );
    await expect(page.locator(".problem-notice")).toContainText(
      "no export “Buton”",
    );
    await shoot(page, "silent-import");
  });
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
