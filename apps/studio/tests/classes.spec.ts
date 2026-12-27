import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import type { TailwindTheme } from "../src/state/tailwind";
import { outsideAgent } from "./pictures";
import { expect, test as base, type Studio } from "./studio";

// Every edit is about some classes of a list, and the others are those that the file has by then.
const theme: TailwindTheme = {
  ...{ step: 4, spacing: {}, sizes: {}, weights: {} },
  text: { sm: 14, lg: 18 },
  colors: { "red-500": "#ef4444", white: "#ffffff" },
  radius: { DEFAULT: 4, md: 6 },
  shadows: { md: "0 4px 6px rgb(0 0 0 / 0.1)" },
};
const source = `export default function Page() {
  return (
    <main className="flex p-4">
      <h1 className="text-sm">Orders</h1>
    </main>
  );
}
`;
/** The app has Tailwind with these classes. */
const withTailwind = (page: Page) =>
  page.route("**/__nox/app", (route) =>
    route.fulfill({
      json: {
        project: { components: [], aliases: [] },
        ...{ tailwind: true, utilities: theme, notices: [] },
      },
    }),
  );
const test = base.extend({
  page: async ({ page }, use) => {
    await withTailwind(page);
    await use(page);
  },
});
test.use({ source });

const select = (studio: Studio, name: string) =>
  studio.layers().filter({ hasText: name }).first().click();
const enter = async (studio: Studio, name: string, value: string) => {
  await studio.field(name).fill(value);
  await studio.field(name).press("Enter");
};
const addClass = async ({ page }: Studio, name: string) => {
  const add = page.getByRole("textbox", { name: "Add class" });
  await add.fill(name);
  await add.press("Enter");
};
/** The classes that the file has on the heading. Two windows can add theirs in any order. */
const classes = (studio: Studio) => () =>
  /<h1\s+className="([^"]*)"/.exec(studio.read())?.[1].split(" ").sort();

test("two classes that are set right after each other are both saved", async ({
  studio,
}) => {
  await select(studio, "h1");
  await studio.choose("boxShadow", "md");
  await enter(studio, "opacity", "50");
  // The page has no CSS for either of them, and shows both.
  const heading = studio.screen().getByRole("heading");
  await expect(heading).toHaveCSS("opacity", "0.5");
  await expect(heading).toHaveCSS("box-shadow", /6px/);
  await studio.saved(
    source.replace('"text-sm"', '"text-sm shadow-md opacity-50"'),
  );
});

test("five edits of a class list without a pause are all saved", async ({
  studio,
}) => {
  await select(studio, "h1");
  await studio.choose("boxShadow", "md");
  await enter(studio, "opacity", "50");
  await addClass(studio, "underline");
  await enter(studio, "fontSize", "18");
  await studio.button("Remove class underline").click();
  await addClass(studio, "italic");
  await studio.saved(
    source.replace('"text-sm"', '"text-lg shadow-md opacity-50 italic"'),
  );
});

test.describe("on the canvas", () => {
  // A handle is where the page has the padding, for which it needs the CSS.
  const styled = source.replace(
    "      <h1",
    "      <style>{`.p-4 { padding: 16px; }`}</style>\n      <h1",
  );
  test.use({ source: styled });
  test("a drag keeps the class that was added right before it", async ({
    studio,
    page,
  }) => {
    await select(studio, "main");
    await addClass(studio, "italic");
    const handle = page.getByRole("button", { name: "Padding top" }).first();
    await studio.dragBy(handle, 0, 9);
    const main = studio.screen().locator("main");
    await expect(main).toHaveCSS("padding-top", "24px");
    await page.mouse.up();
    await studio.saved(styled.replace('"flex p-4"', '"flex p-6 italic"'));
    // One step for the drag, and one for the class.
    await studio.button("Undo").click();
    await studio.saved(styled.replace('"flex p-4"', '"flex p-4 italic"'));
    await studio.button("Undo").click();
    await studio.saved(styled);
    await studio.button("Redo").click();
    await studio.saved(styled.replace('"flex p-4"', '"flex p-4 italic"'));
  });
});

test("two windows change the same class list at the same moment", async ({
  studio,
}) => {
  test.setTimeout(180_000);
  const other = await studio.another();
  await withTailwind(other.page);
  await other.page.reload();
  await other.loaded();
  await select(studio, "h1");
  await select(other, "h1");
  await Promise.all([
    (async () => {
      await studio.choose("boxShadow", "md");
      await addClass(studio, "italic");
      await enter(studio, "fontSize", "18");
    })(),
    (async () => {
      await enter(other, "opacity", "50");
      await addClass(other, "underline");
    })(),
  ]);
  await expect
    .poll(classes(studio), { timeout: 20_000 })
    .toEqual(["italic", "opacity-50", "shadow-md", "text-lg", "underline"]);
  await studio.saved(studio.read());
  await other.page.context().close();
});

test("an agent changes classes next to those that a person adds", async ({
  studio,
  page,
}) => {
  test.setTimeout(180_000);
  const outside = await outsideAgent(page, {
    command: process.execPath,
    args: [resolve("apps/studio/agent/mcp.mjs")],
    env: { NOX_STUDIO_STATE_DIR: resolve(studio.file, "../state") },
  });
  try {
    await select(studio, "h1");
    const path = await outside.ask("Give the title some depth");
    await outside.edit(path, (id) => [
      { type: "class", id: id("h1"), add: ["shadow-md", "underline"] },
    ]);
    await outside.use("studio_commit", { note: "It has a shadow." });
    const review = page.getByRole("region", {
      name: "Ready for you to review",
    });
    await expect(review).toBeVisible();
    await page.getByRole("button", { name: /^Changed h1, line/ }).click();
    const change = page.getByRole("group", { name: "Changed h1" });
    await expect(change).toContainText("Added classes shadow-md underline");
    await change.getByRole("button", { name: "Close this change" }).click();
    // By hand in the draft, without a pause.
    await page.getByRole("tab", { name: "Properties" }).click();
    await enter(studio, "opacity", "50");
    await addClass(studio, "italic");
    const list = page.getByRole("list", { name: "Classes" });
    await expect(list.getByRole("listitem")).toHaveText([
      ...["text-sm", "shadow-md", "underline", "opacity-50", "italic"],
    ]);
    await expect(async () => {
      // The person can be faster than what the agent has read.
      const { layers } = await outside.use("studio_read", {
        path,
        include: ["layers"],
      });
      const title = (layers as { name: string; properties: object }[]).find(
        (l) => l.name === "h1",
      );
      expect(title?.properties).toMatchObject({
        className: "text-sm shadow-md underline opacity-50 italic",
      });
    }).toPass();
    await outside.edit(path, (id) => [
      {
        ...{ type: "class", id: id("h1") },
        ...{ add: ["text-lg"], remove: ["text-sm"] },
      },
      { type: "class", id: id("h1"), remove: ["underline"] },
    ]);
    await outside.use("studio_commit", { note: "It is larger as well." });
    await page.getByRole("tab", { name: "Assistant" }).click();
    await expect(page.getByText("It is larger as well.")).toBeVisible();
    await review.getByRole("button", { name: "Save" }).click();
    await studio.saved(
      source.replace('"text-sm"', '"text-lg shadow-md opacity-50 italic"'),
    );
  } finally {
    await outside.close();
  }
});

test("the classes of a draft are taken back on their own", async ({
  studio,
  page,
}) => {
  test.setTimeout(180_000);
  const outside = await outsideAgent(page, {
    command: process.execPath,
    args: [resolve("apps/studio/agent/mcp.mjs")],
    env: { NOX_STUDIO_STATE_DIR: resolve(studio.file, "../state") },
  });
  try {
    await select(studio, "h1");
    const path = await outside.ask("Give the title some depth");
    await outside.edit(path, (id) => [
      {
        ...{ type: "class", id: id("h1") },
        ...{ add: ["text-lg", "shadow-md"], remove: ["text-sm"] },
      },
      { type: "class", id: id("main"), add: ["gap-2"] },
    ]);
    await outside.use("studio_commit", { note: "It has a shadow." });
    const review = page.getByRole("region", {
      name: "Ready for you to review",
    });
    await expect(review).toBeVisible();
    await page.getByRole("button", { name: /^Changed h1, line/ }).click();
    const change = page.getByRole("group", { name: "Changed h1" });
    await expect(change).toContainText(
      "Takes away classes text-lg shadow-md and puts back class text-sm",
    );
    await change.getByRole("button", { name: "Take back" }).click();
    await expect(change).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /^Changed h1, line/ }),
    ).toHaveCount(0);
    await review.getByRole("button", { name: "Save" }).click();
    await studio.saved(source.replace('"flex p-4"', '"flex p-4 gap-2"'));
  } finally {
    await outside.close();
  }
});
