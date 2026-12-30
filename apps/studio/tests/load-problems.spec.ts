import { writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { shoot } from "./replay";
import { expect, Studio, test } from "./studio";

const good = `import { Stack, Text } from "@lesomnus/nox";
import { title } from "./words";

export default () => <Stack gap={8}><Text>{title}</Text></Stack>;
`;
// Vite leaves out an import that nothing uses.
const wrong = good
  .replace("import { title }", "import { title, subtitle }")
  .replace("{title}<", "{title}{subtitle}<");

// Vite logs the wrong import as well.
test.use({ logs: /^\[vite\]|(status of 500|ERR_FAILED).*(words|never)\.tsx/ });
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

test("a file that did not arrive is loaded by “Try again”", async ({
  studio,
  page,
}) => {
  const words = join(dirname(studio.file), "words.tsx");
  writeFileSync(words, `export const title = "Hello";\n`);
  studio.write(good);
  await expect(studio.node(1)).toHaveText("Hello");

  await page.route(/words\.tsx\?t=/, (route) => route.abort());
  writeFileSync(words, `export const title = "Next";\n`);
  const notice = page.locator(".problem-notice");
  await expect(notice).toBeVisible();
  const again = notice.getByRole("button", { name: "Try again" });
  await expect(studio.node(1)).toHaveText("Hello");
  await page.unroute(/words\.tsx\?t=/);
  await again.click();
  await expect(studio.node(1)).toHaveText("Next");
  await expect(notice).toHaveCount(0);
});

test("a problem goes also if the update that solves it was lost", async ({
  studio,
  page,
}) => {
  let lost = 0;
  let losing = false;
  // Vite's own connection of the frame.
  await page.routeWebSocket(/screen\.localhost/, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((data) => {
      if (losing && JSON.parse(String(data)).type === "update") lost++;
      else socket.send(data);
    });
  });
  await page.reload();
  await studio.loaded();
  const words = join(dirname(studio.file), "words.tsx");
  writeFileSync(words, `export const title = "Hello";\n`);
  studio.write(good);
  await expect(studio.node(1)).toHaveText("Hello");
  const notice = page.locator(".problem-notice");
  // Another version, and the one that is still shown.
  for (const next of [good.replace("gap={8}", "gap={12}"), good]) {
    losing = false;
    lost = 0;
    studio.write(good);
    await expect(studio.node(0)).toHaveCSS("gap", "8px");
    studio.write(wrong);
    await expect(notice).toContainText("has no export “subtitle”");
    losing = true;
    studio.write(next);
    await expect.poll(() => lost).toBeGreaterThan(0);
    await expect(notice).toHaveCount(0);
    await expect(studio.node(0)).toHaveCSS(
      "gap",
      next === good ? "8px" : "12px",
    );
  }
});

test("a file that is right again stays so if “Try again” answers late", async ({
  studio,
  page,
}) => {
  const words = join(dirname(studio.file), "words.tsx");
  writeFileSync(words, `export const title = "Hello";\n`);
  studio.write(good);
  await expect(studio.node(1)).toHaveText("Hello");
  studio.write(wrong);
  const notice = page.locator(".problem-notice");
  await expect(notice).toContainText("has no export “subtitle”");

  // The wrong version arrives once more, but only after the right one.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let holds = () => {};
  const held = new Promise<void>((resolve) => (holds = resolve));
  await page.route(
    /profile\.tsx\?.*\bt=/,
    async (route) => {
      const response = await route.fetch();
      holds();
      await released;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await notice.getByRole("button", { name: "Try again" }).click();
  await held;
  studio.write(good.replace("gap={8}", "gap={12}"));
  await expect(studio.node(0)).toHaveCSS("gap", "12px");
  await expect(notice).toHaveCount(0);

  const reports: number[] = [];
  page.on("request", (request) => {
    const text = request.postData();
    if (!text?.includes('"preview.report"')) return;
    reports.push(JSON.parse(text).params.diagnostics.length);
  });
  const late = page.waitForEvent("requestfinished", (r) =>
    /profile\.tsx\?.*\bt=/.test(r.url()),
  );
  release();
  await late;
  // The page answers in order, so it knew of the late one before it shows this.
  studio.write(good.replace("gap={8}", "gap={16}"));
  await expect(studio.node(0)).toHaveCSS("gap", "16px");
  await expect.poll(() => reports).toContain(0);
  expect(reports.filter(Boolean)).toEqual([]);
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
  await expect(notice).toContainText("The screen does not run");
  studio.write(good);
  await expect(studio.node(1)).toHaveText("Hello", { timeout: 20_000 });
  await expect(notice).toHaveCount(0);
});

test.describe("a screen that never rendered", () => {
  // Nox has nothing with this name, and should never get it.
  const layout = `import { NotInNox, Stack, Text } from "@lesomnus/nox";

export default () => (
  <Stack gap={8}>
    <Text>Alpha</Text>
    <NotInNox>New</NotInNox>
  </Stack>
);
`;
  for (const [what, source] of [
    ["an import of what is not exported", layout],
    [
      "an import of a file that is missing",
      layout
        .replace("NotInNox, ", "")
        .replace("\n\n", `\nimport { NotInNox } from "./not-there";\n\n`),
    ],
  ])
    test(`is edited as its file says, with ${what}`, async ({
      studio: first,
      page,
    }) => {
      // The dev server knows a version of the first screen that worked.
      const file = join(dirname(first.file), "never.tsx");
      const studio = new Studio(page, first.url, file);
      studio.write(source);
      await page.evaluate(
        (path) => sessionStorage.setItem("nox-studio-screen", path),
        relative(process.cwd(), file).replaceAll("\\", "/"),
      );
      await page.reload();
      const notice = page.locator(".problem-notice");
      await expect(notice).toContainText("The screen does not run", {
        timeout: 20_000,
      });
      await expect(notice).toContainText(/NotInNox|\.\/not-there/);
      await expect(notice).toContainText("The canvas is empty");
      await expect(studio.layers()).toHaveCount(3);
      await studio.selectLayer(0);
      const gap = page.getByLabel("Gap", { exact: true });
      await expect(gap).toHaveValue("8");
      await gap.fill("30");
      await gap.press("Enter");
      let now = source.replace("gap={8}", "gap={30}");
      await expect.poll(studio.read).toBe(now);
      await expect(gap).toHaveValue("30");
      // The next edit is about the file as it is now, not as it was at the start.
      await studio.selectLayer(1);
      await page.keyboard.press("Delete");
      now = now.replace("    <Text>Alpha</Text>\n", "");
      await expect.poll(studio.read).not.toContain("Alpha");
      await expect(studio.layers()).toHaveCount(2);
      await studio.selectLayer(0);
      await gap.fill("12");
      await gap.press("Enter");
      await expect.poll(studio.read).toContain("gap={12}");
      await expect(gap).toHaveValue("12");
      // Tidy finds what the file has now, and once.
      const tidy = page.getByRole("region", { name: "Tidy" });
      await tidy.getByRole("button", { name: /^Tidy · 1/ }).click();
      await tidy.getByRole("button", { name: "Apply the exact one" }).click();
      await expect.poll(studio.read).toContain('gap="md"');
      // It says so as long as it has the keyboard, and then goes.
      await expect(tidy).toHaveText("Nothing is left to tidy up.");
      await page.locator(".viewport").focus();
      await expect(tidy).toHaveCount(0);
      await expect(notice).toContainText("The screen does not run");

      studio.write(good.replace("{title}", "Hello").replace(/.*words.*\n/, ""));
      await expect(studio.node(1)).toHaveText("Hello", { timeout: 20_000 });
      await expect(notice).toHaveCount(0);
      await expect(gap).toHaveValue("8");
    });
});
