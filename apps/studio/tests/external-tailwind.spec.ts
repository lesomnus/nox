import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { check } from "prettier";
import { built, layer, test, type App } from "./external";
import { outsideAgent } from "./pictures";
import { expect, type Studio } from "./studio";

// The CSS on the page is what Tailwind writes, which `tailwind.spec.ts` only has a stub for.
test.use({
  example: { name: "studio-tailwind", screen: "src/screens/projects.tsx" },
});
/** Tailwind has a program for every platform, which npm leaves out where there is none. */
test.beforeEach(({ app }) => {
  let problem = "";
  try {
    const from = createRequire(join(app.root, "package.json"));
    const vite = createRequire(from.resolve("@tailwindcss/vite"));
    createRequire(vite.resolve("@tailwindcss/node"))("@tailwindcss/oxide");
  } catch (e) {
    problem = String(e).split("\n")[0];
  }
  test.skip(
    !!problem && !process.env.CI,
    `Tailwind does not run on ${process.platform}-${process.arch}: ${problem}`,
  );
});
/** An agent outside of Studio that works on the app. */
const agentOf = (app: App, { page }: Studio) =>
  outsideAgent(page, {
    command: process.execPath,
    args: [app.cli, "mcp", "--root", app.root],
    env: {
      NOX_STUDIO_STATE_DIR: "",
      NOX_STUDIO_MCP: process.env.NOX_STUDIO_MCP ?? built("nox-studio-mcp"),
    },
  });
/** The rules that Studio put on the page to draw something. */
const drawn = (studio: { screen(): import("@playwright/test").FrameLocator }) =>
  studio
    .screen()
    .locator("html")
    .evaluate((html) =>
      [
        ...html.querySelectorAll<HTMLStyleElement>("style[data-nox-overlay]"),
      ].flatMap((s) =>
        [...(s.sheet?.cssRules ?? [])]
          .map((rule) => rule.cssText)
          .filter((text) => !text.includes(":empty")),
      ),
    );

test("a value becomes a class, and Tailwind takes over from Studio", async ({
  app,
  studio,
}) => {
  const main = studio.screen().locator("main");
  await expect(main).toHaveCSS("padding-top", "16px");
  await expect(main).toHaveCSS("color", "rgb(29, 36, 51)");
  // The dark canvas of Studio would hide such a text.
  await expect(studio.screen().locator("body")).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  // The app has no components of Nox, so nothing of their theme is on the page.
  await expect(studio.screen().locator("html")).not.toHaveAttribute(
    "data-ui-theme",
  );
  await layer(studio, "main").click();
  await expect(studio.field("padding")).toHaveValue("16");
  await studio.field("padding").fill("44");
  await studio.field("padding").press("Enter");
  await expect(main).toHaveCSS("padding-top", "44px");
  await expect
    .poll(app.diff)
    .toEqual([
      '-\t\t<main className="flex flex-col gap-4 p-4 text-ink">',
      '+\t\t<main className="flex flex-col gap-4 p-11 text-ink">',
    ]);
  // Nothing is left of what Studio drew once the CSS of the class is there.
  await expect.poll(() => drawn(studio), { timeout: 30_000 }).toEqual([]);
  await expect(main).toHaveCSS("padding-top", "44px");

  await layer(studio, "h1").click();
  const color = studio.page.getByRole("combobox", {
    name: "Color",
    exact: true,
  });
  // The colors of the app come before the many of Tailwind.
  await studio.page.getByRole("button", { name: "Choose color" }).click();
  const colors = studio.page.getByRole("group", {
    name: "Color colors of the app",
  });
  await expect(colors.getByRole("button").nth(0)).toHaveText("brand");
  await expect(colors.getByRole("button").nth(1)).toHaveText("ink");
  await color.fill("brand");
  await color.press("Enter");
  await expect
    .poll(studio.read)
    .toContain('<h1 className="text-lg font-bold text-brand">');
  await expect(studio.screen().getByRole("heading")).toHaveCSS(
    "color",
    "rgb(59, 91, 219)",
  );
  await expect.poll(() => drawn(studio), { timeout: 30_000 }).toEqual([]);
});

test("the two axes of a gap are edited on their own", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  const card = studio.screen().locator(".card");
  await layer(studio, "div").click();
  await expect(studio.field("columnGap")).toHaveValue("8");
  await expect(studio.field("rowGap")).toHaveValue("24");
  await expect(studio.field("padding")).toHaveValue("18");
  await studio.field("columnGap").fill("12");
  await studio.field("columnGap").press("Enter");
  await expect(card).toHaveCSS("column-gap", "12px");
  await expect
    .poll(studio.read)
    .toContain("flex-wrap gap-x-3 gap-y-6 rounded-md");
  // On the canvas as well.
  const handle = page.locator('.spacing[data-kind="gap"][data-axis="y"]');
  const box = (await handle.first().boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 4, { steps: 4 });
  await page.mouse.move(x, y + 8, { steps: 4 });
  await expect(card).toHaveCSS("row-gap", "32px");
  await page.mouse.up();
  await expect
    .poll(studio.read)
    .toContain("flex-wrap gap-x-3 gap-y-8 rounded-md");
  await expect(card).toHaveCSS("column-gap", "12px");
  await studio.button("Undo").click();
  await studio.button("Undo").click();
  await expect.poll(app.diff).toEqual([]);
});

test("the look of an element is written as classes", async ({
  app,
  studio,
}) => {
  const card = studio.screen().locator(".card");
  await layer(studio, "div").click();
  await expect(studio.field("borderRadius")).toHaveValue("6");
  await studio.field("borderRadius").fill("8");
  await studio.field("borderRadius").press("Enter");
  await expect.poll(studio.read).toContain("gap-y-6 rounded-lg p-gutter");
  await expect(card).toHaveCSS("border-top-left-radius", "8px");
  await studio.choose("boxShadow", "md");
  await expect
    .poll(studio.read)
    .toContain("rounded-lg p-gutter md:p-8 shadow-md");
  await studio.field("opacity").fill("50");
  await studio.field("opacity").press("Enter");
  await expect.poll(studio.read).toContain("shadow-md opacity-50");
  // All of it comes from the CSS of Tailwind in the end.
  await expect.poll(() => drawn(studio), { timeout: 30_000 }).toEqual([]);
  await expect(card).toHaveCSS("opacity", "0.5");
  await expect(card).toHaveCSS("box-shadow", /6px/);
  await expect(card).toHaveCSS("border-top-left-radius", "8px");
  expect(app.diff()).toHaveLength(2);
});

test("a draft has the CSS of its classes before it is saved", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await layer(studio, "main").click();
  const outside = await agentOf(app, studio);
  try {
    await page
      .getByRole("radiogroup", { name: "Frame width" })
      .first()
      .getByRole("radio", { name: "960", exact: true })
      .click();
    const path = await outside.ask("Make the card larger and rounder");
    const { width } = await outside.look({ width: 800 });
    expect(width).toBe(800);
    const change = async (className: string) => {
      await outside.edit(path, (id) => [
        { type: "set", id: id("div"), name: "className", value: className },
      ]);
      return outside.look({ width: 800 });
    };
    const own = "card flex flex-wrap gap-x-2 gap-y-6 p-gutter";
    // Nothing else in the app has these, and Studio draws no variant by itself.
    let seen = await change(`${own} rounded-xl shadow-lg md:p-12 bg-[#ff0000]`);
    expect(seen.shows_your_draft).toBe(true);
    expect(seen.classes_without_css).toBeUndefined();
    // The card begins 16 pixels below the title, and its corners are round.
    const card = studio.screen().locator(".card");
    const top = await card.evaluate((n) => (n as HTMLElement).offsetTop);
    expect(await seen.at(400, top + 5)).toBe("255,0,0");
    expect(await seen.at(17, top + 1)).not.toBe("255,0,0");
    await expect(card).toHaveCSS("border-top-left-radius", "12px");
    await expect(card).toHaveCSS("box-shadow", /15px/);
    await expect(card).toHaveCSS("padding-left", "48px");
    // Another one follows, and Tailwind does not know everything.
    seen = await change(`${own} md:p-14 bg-[#0000ff] rounded-huge`);
    expect(await seen.at(400, top + 5)).toBe("0,0,255");
    expect(seen.classes_without_css).toEqual(["rounded-huge"]);
    await expect(card).toHaveCSS("padding-left", "56px");
    expect(app.diff()).toEqual([]);
    await outside.use("studio_cancel");
  } finally {
    await outside.close();
  }
});

test("a frame that is still loading gets the CSS of an edit", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await layer(studio, "main").click();
  const outside = await agentOf(app, studio);
  try {
    const path = await outside.ask("Give it more room");
    const pad = (name: string, own: string, size: number) =>
      outside.edit(path, (id) => [
        {
          type: "set",
          id: id(name),
          name: "className",
          // Studio draws no variant by itself.
          value: `${own} min-[1px]:p-[${size}px]`,
        },
      ]);
    await pad("h1", "text-lg", 61);
    const title = studio.screen().locator("h1");
    await expect(title).toHaveCSS("padding-top", "61px");

    // The frame has asked for the CSS as it was before the next edit.
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    let hold = () => {};
    const held = new Promise<void>((resolve) => (hold = resolve));
    const css = /\/app\.css(\?|$)/;
    await page.route(css, async (route) => {
      const response = await route.fetch();
      hold();
      await released;
      await route.fulfill({ response });
    });
    // Vite tells it of the change meanwhile, and only once.
    const told = new Promise<void>((resolve) =>
      page.on("websocket", (socket) =>
        socket.on("framereceived", ({ payload }) => {
          if (/"update".*app\.css/.test(String(payload))) resolve();
        }),
      ),
    );
    await page.reload();
    await held;
    await pad("div", "card", 62);
    await told;
    release();
    await studio.loaded();
    const card = studio.screen().locator(".card");
    await expect(card).toHaveCSS("padding-top", "62px");
    await expect(title).toHaveCSS("padding-top", "61px");
    const seen = await outside.look();
    expect(seen.classes_without_css).toBeUndefined();
    await outside.use("studio_cancel");
  } finally {
    await outside.close();
  }
});

test("edits that follow each other at once all have their CSS", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await layer(studio, "main").click();
  const outside = await agentOf(app, studio);
  try {
    for (const [round, count] of [2, 2, 5, 5].entries()) {
      const path = await outside.ask(`Color it, please, ${round}`);
      const read = { path, include: ["layers"] };
      let { revision, layers } = await outside.use("studio_read", read);
      const id = (name: string): string =>
        layers.find((l: { name: string }) => l.name === name).id;
      // Nobody else has these classes, and Studio draws no variant by itself.
      const size = (step: number) => 21 + round * 10 + step;
      for (let step = 0; step < count; step++) {
        const [name, own] = step % 2 ? ["div", "card"] : ["h1", "text-lg"];
        const value = `${own} min-[1px]:p-[${size(step)}px]`;
        const commands = [
          { type: "set", id: id(name), name: "className", value },
        ];
        const edit = { path, revision, commands };
        ({ revision } = await outside.use("studio_edit", edit));
      }
      const seen = await outside.look();
      expect(seen.classes_without_css).toBeUndefined();
      const last = (odd: number) =>
        `${size((count - 1) % 2 === odd ? count - 1 : count - 2)}px`;
      const screen = studio.screen();
      const isStyled = async () => {
        await expect(screen.locator("h1")).toHaveCSS("padding-top", last(0));
        await expect(screen.locator(".card")).toHaveCSS("padding-top", last(1));
      };
      await isStyled();
      await expect(page.locator(".holder-banner")).toBeVisible();
      await page.getByRole("radio", { name: "Preview" }).check();
      await isStyled();
      await page.keyboard.press("Control+e");
      await outside.use("studio_cancel");
      // The page takes the next request once it knows that this one is over.
      await expect(page.locator(".holder-banner")).toHaveCount(0);
    }
    expect(app.diff()).toEqual([]);
  } finally {
    await outside.close();
  }
});

test("a class keeps the ones for a width, and a style can become one", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  const card = studio.screen().locator(".card");
  await page
    .getByRole("radiogroup", { name: "Frame width" })
    .first()
    .getByRole("radio", { name: "960", exact: true })
    .click();
  await layer(studio, "div").click();
  const note = page.locator(".field-conditions").first();
  await expect(note).toHaveText("32px only from 768px up, by md:p-8");
  await studio.field("padding").fill("12");
  await studio.field("padding").press("Enter");
  await expect.poll(studio.read).toContain("rounded-md p-3 md:p-8");
  await expect(card).toHaveCSS("padding-top", "32px");
  await expect(note).toHaveText("32px only from 768px up, by md:p-8");

  // Somebody wrote a style by hand.
  const file = join(app.root, "src/screens/projects.tsx");
  const [before] = /<div className="[^"]*"/.exec(studio.read())!;
  writeFileSync(
    file,
    studio.read().replace(before, `${before} style={{ padding: 20 }}`),
  );
  await expect(card).toHaveCSS("padding-top", "20px");
  await layer(studio, "div").click();
  await expect(note).toContainText("Overrides 32px from 768px up, by md:p-8");
  await page
    .getByRole("combobox", { name: "Where the padding counts" })
    .click();
  await page.getByRole("option", { name: "Only below 768px" }).click();
  await expect.poll(studio.read).toContain('rounded-md p-5 md:p-8">');
  await expect(card).toHaveCSS("padding-top", "32px");

  // The other side of the width.
  writeFileSync(
    file,
    studio.read().replace('p-5 md:p-8"', 'p-5 md:p-8" style={{ padding: 40 }}'),
  );
  await expect(card).toHaveCSS("padding-top", "40px");
  await layer(studio, "div").click();
  await page
    .getByRole("combobox", { name: "Where the padding counts" })
    .click();
  await page.getByRole("option", { name: "Only from 768px up" }).click();
  await expect.poll(studio.read).toContain('rounded-md p-5 md:p-10">');
  await expect(card).toHaveCSS("padding-top", "40px");
  const settings = JSON.parse(app.read(".prettierrc.json"));
  expect(
    await check(studio.read(), { ...settings, parser: "typescript" }),
  ).toBe(true);
});
