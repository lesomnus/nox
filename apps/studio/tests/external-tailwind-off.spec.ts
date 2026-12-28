import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { check } from "prettier";
import { layer, test, type App } from "./external";
import { expect } from "./studio";

// The app of `external-tailwind.spec.ts` without the setting. Studio then does what it does for
// every app, and does not even load what it knows about Tailwind: these modules throw.
const studioAt = "node_modules/@lesomnus/nox-studio/apps/studio/vite";
const entered = 'throw new Error("Studio entered the code for Tailwind.");\n';
test.use({
  example: {
    name: "studio-tailwind",
    screen: "src/screens/projects.tsx",
    files: {
      [`${studioAt}/tailwind.ts`]: entered,
      [`${studioAt}/draft-classes.ts`]: entered,
      "nox-studio.config.ts": readFileSync(
        "examples/studio-tailwind/nox-studio.config.ts",
        "utf8",
      ).replace("tailwind: true", "tailwind: false"),
    },
  },
});
test.beforeEach(({ app }) => {
  let problem = "";
  try {
    const from = createRequire(join(app.root, "package.json"));
    const vite = createRequire(from.resolve("@tailwindcss/vite"));
    createRequire(vite.resolve("@tailwindcss/node"))("@tailwindcss/oxide");
  } catch (e) {
    problem = String(e).split("\n")[0];
  }
  test.skip(!!problem && !process.env.CI, `Tailwind does not run: ${problem}`);
});
const expectTidy = async (app: App) => {
  const settings = JSON.parse(app.read(".prettierrc.json"));
  const code = app.read("src/screens/projects.tsx");
  expect(await check(code, { ...settings, parser: "typescript" })).toBe(true);
};

test("values go to the style of an element with classes", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  const main = studio.screen().locator("main");
  await expect(main).toHaveCSS("padding-top", "16px");
  await layer(studio, "main").click();
  // The classes are a list, and what they give is there as for any other class.
  const classes = page.getByRole("list", { name: "Classes" });
  await expect(classes.getByRole("listitem")).toHaveText([
    ...["flex", "flex-col", "gap-4", "p-4", "text-ink"],
  ]);
  const padding = studio.field("padding");
  await expect(padding).toHaveValue("");
  await expect(padding).toHaveAttribute("placeholder", "16");
  await padding.fill("44");
  await padding.press("Enter");
  await expect(main).toHaveCSS("padding-top", "44px");
  const styled =
    '+\t\t<main className="flex flex-col gap-4 p-4 text-ink" style={{ padding: 44 }}>';
  await expect.poll(app.diff).toContain(styled);
  await expect(padding).toHaveValue("44");

  await layer(studio, "h1").click();
  const color = page.getByRole("textbox", { name: "Color", exact: true });
  await studio.button("Choose color").click();
  await expect(
    page.getByRole("group", { name: "Color colors of the app" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await color.fill("#3b5bdb");
  await color.press("Enter");
  const title = studio.screen().getByRole("heading");
  await expect(title).toHaveCSS("color", "rgb(59, 91, 219)");
  await expect
    .poll(studio.read)
    .toContain(
      `<h1 className="text-lg font-bold" style={{ color: '#3b5bdb' }}>`,
    );

  await layer(studio, "div").click();
  const card = studio.screen().locator(".card");
  await expect(studio.field("borderRadius")).toHaveAttribute(
    "placeholder",
    "6",
  );
  await studio.field("borderRadius").fill("8");
  await studio.field("borderRadius").press("Enter");
  await expect(card).toHaveCSS("border-top-left-radius", "8px");
  await expect.poll(studio.read).toContain("borderRadius: 8");
  // No class came or went.
  expect(app.diff().filter((line) => line.startsWith("+"))).toHaveLength(
    app.diff().length - 3,
  );
  expect(studio.read().match(/className="[^"]*"/g)).toEqual(
    app
      .git("show", "HEAD:src/screens/projects.tsx")
      .match(/className="[^"]*"/g),
  );
  await expectTidy(app);
});

test("a handle on the canvas changes the style, and Tailwind stays that of the app", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  const main = studio.screen().locator("main");
  await layer(studio, "main").click();
  // It snaps to the same steps as in an app without Tailwind.
  await studio.dragBy(studio.button("Padding top").first(), 0, 9);
  await expect(main).toHaveCSS("padding-top", "24px");
  await page.mouse.up();
  await expect.poll(studio.read).toContain("style={{ padding");
  await expect(main).toHaveCSS("padding-top", "24px");
  await expectTidy(app);

  // Somebody can still type a class. It has its CSS when the file has it, as in the app.
  const add = page.getByRole("textbox", { name: "Add class" });
  await add.fill("md:mt-13 mt-13");
  await add.press("Enter");
  await expect.poll(studio.read).toContain("text-ink md:mt-13 mt-13");
  await expect(main).toHaveCSS("margin-top", "52px");

  const info = await (await page.request.get(`${studio.url}__nox/app`)).json();
  expect(info).toMatchObject({ tailwind: true, notices: [] });
  expect(info.utilities).toBeUndefined();
  expect(existsSync(join(app.root, ".nox-studio/draft-classes.txt"))).toBe(
    false,
  );
});

test("a style says which classes for a width it overrides", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  const widen = (width: string) =>
    page
      .getByRole("radiogroup", { name: "Frame width" })
      .first()
      .getByRole("radio", { name: width, exact: true })
      .click();
  const card = studio.screen().locator(".card");
  await widen("320");
  await layer(studio, "div").click();
  const note = page.locator(".field-conditions").first();
  await expect(card).toHaveCSS("padding-top", "18px");
  await expect(note).toHaveText("Also 32px from 768px up, by md:p-8");
  await widen("960");
  await expect(card).toHaveCSS("padding-top", "32px");
  await expect(note).toHaveText("32px only from 768px up, by md:p-8");

  await studio.field("padding").fill("12");
  await studio.field("padding").press("Enter");
  await expect(card).toHaveCSS("padding-top", "12px");
  await expect(note).toContainText("Overrides 32px from 768px up, by md:p-8");
  await expect.poll(studio.read).toContain("style={{ padding: 12 }}");
  const saved = studio.read();
  await page
    .getByRole("combobox", { name: "Where the padding counts" })
    .click();
  await page.getByRole("option", { name: "Only below 768px" }).click();
  // Studio writes no classes here, so somebody else has to.
  await expect(note.getByRole("status")).toContainText(
    "Studio writes styles in this app, not classes",
  );
  await note.getByRole("button", { name: "Ask the assistant" }).click();
  await expect(page.locator("#canvas-ask")).toHaveValue(
    "Let the padding 12 of this count only below 768px, so that md:p-8 counts otherwise.",
  );
  expect(studio.read()).toBe(saved);
  await expectTidy(app);
});

test("a hint tells of the setting until it is dismissed", async ({
  studio,
}) => {
  const { page } = studio;
  const text = /This app uses Tailwind\. Studio writes styles, not classes\./;
  const count = page.locator(".studio-status .issue-count");
  await expect(count).toHaveAttribute("data-found", "true");
  await page.getByRole("button", { name: /Issues?$/ }).click();
  const hint = page.getByRole("listitem").filter({ hasText: text });
  await expect(hint).toContainText("experimental setting: tailwind: true");
  await hint.getByRole("button", { name: "Dismiss" }).click();
  await expect(hint).toHaveCount(0);
  await page.reload();
  await studio.loaded();
  await expect(studio.layers().first()).toBeVisible();
  await expect(count).toBeVisible();
  await expect(page.getByText(text)).toHaveCount(0);
  await expect(count).toHaveAttribute("data-found", "false");
});
