import type { Page } from "@playwright/test";
import { format } from "prettier";
import { expect, test, type Studio } from "./studio";

const empty = `import { Stack } from "@lesomnus/nox";

export default function Talk() {
  return <Stack gap={16} padding={24}></Stack>;
}
`;
test.use({ source: empty });

const find = async (page: Page, query: string) => {
  await page.keyboard.press("/");
  await page.getByRole("combobox", { name: "Find a component" }).fill(query);
};
const first = (page: Page) => page.getByRole("option").first();
/** Inserts the best match and returns what the file has then. */
async function add(studio: Studio, page: Page, query: string) {
  const before = studio.read();
  await find(page, query);
  await page.keyboard.press("Enter");
  await expect.poll(studio.read).not.toBe(before);
  const after = studio.read();
  await studio.saved(after);
  return after;
}
const layer = (studio: Studio, name: string | RegExp) =>
  studio.layers().filter({ hasText: name }).first();
const region = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

test("a comment is inserted, edited and gets reactions and actions in their places", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  expect(await add(studio, page, "comment")).toContain(
    `<Comment author="Mina" metadata="09:00">\n        Can you review the chart?\n      </Comment>`,
  );
  const comment = studio.screen().getByRole("article");
  await expect(comment).toHaveAccessibleName("Mina");
  await expect(studio.selection()).toBeVisible();

  const author = page.getByRole("textbox", { name: "Author", exact: true });
  await author.fill("Noor");
  await author.press("Enter");
  await expect.poll(studio.read).toContain('author="Noor"');
  await studio.saved(studio.read());
  await expect(comment).toHaveAccessibleName("Noor");
  // The others are places for elements.
  for (const slot of ["avatar", "actions", "reactions"])
    await expect(
      region(page, "Slots").getByRole("button", {
        name: `Insert into ${slot}`,
        exact: true,
      }),
    ).toBeVisible();

  expect(await add(studio, page, "reactions")).toContain(
    "reactions={\n          <CommentReactions",
  );
  const thumbs = studio.screen().getByRole("button", {
    name: "React with 👍",
  });
  await expect(thumbs).toHaveText("👍 2");
  const count = page.getByRole("spinbutton", { name: "Reactions 👍" });
  await count.fill("5");
  await count.press("Enter");
  await expect.poll(studio.read).toContain('{ "👍": 5, "🎉": 1 }');
  await studio.saved(studio.read());
  await expect(thumbs).toHaveText("👍 5");

  await layer(studio, "Can you review").click();
  await add(studio, page, "comment actions");
  // They would wait for a pointer that the canvas keeps to itself.
  const actions = studio.screen().getByRole("group", {
    name: "Comment actions",
  });
  await expect(actions).toHaveCSS("opacity", "1");
  const row = studio.layers().filter({ hasText: "CommentActions" });
  await expect(row.locator(".layer-prop")).toHaveText("actions");

  await layer(studio, "ReactionPicker").click();
  await studio.choose("variant", "outline");
  await expect.poll(studio.read).toContain('variant="outline"');
  const source = studio.read();
  expect(await format(source, { parser: "typescript" })).toBe(source);
});

test("parts that do not fit say why", async ({ studio, page }) => {
  await studio.writeOutside(`import { Form, Stack } from "@lesomnus/nox";

export default function Talk() {
  return (
    <Form>
      <Stack padding={24} />
    </Form>
  );
}
`);
  const before = studio.read();
  await studio.selectLayer(1);
  await find(page, "comment actions");
  // They come below the first one that can go in.
  const part = (name: string) =>
    page.getByRole("option", { name, exact: true });
  await expect(part("Comment actions")).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(part("Comment actions")).toContainText(
    "CommentActions belongs directly inside Comment.",
  );
  const query = page.getByRole("combobox", { name: "Find a component" });
  await query.fill("composer");
  await expect(part("Comment composer")).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await part("Comment composer").click({ force: true });
  await expect(page.locator(".quick-hint")).toContainText(
    "a form cannot be inside another form",
  );
  expect(studio.read()).toBe(before);
});

test("a discussion works in Preview after its controls got a state", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  const source = await add(studio, page, "discussion");
  expect(await format(source, { parser: "typescript" })).toBe(source);
  const screen = studio.screen();
  await expect(screen.getByRole("article")).toHaveCount(3);
  await expect(screen.getByRole("textbox")).toBeVisible();
  await expect(layer(studio, /^Mention|replyTo/)).toBeVisible();

  for (const [name, code] of [
    ["CommentThread", "onExpandedChange={setRepliesOpen}"],
    [
      "CommentComposer",
      "onChange={(event) => setDraft(event.currentTarget.value)}",
    ],
  ]) {
    await layer(studio, name).click();
    await region(page, "State").getByRole("button").click();
    await page
      .getByRole("group", { name: "Code to add" })
      .getByRole("button", { name: "Apply" })
      .click();
    await expect.poll(studio.read).toContain(code);
    await studio.saved(studio.read());
  }

  await page.keyboard.press("p");
  const field = screen.getByRole("textbox", { name: "Write a comment" });
  const send = screen.getByRole("button", { name: "Send" });
  await expect(send).toBeDisabled();
  await field.click();
  await page.keyboard.type("Looks good");
  await expect(field).toHaveValue("Looks good");
  await expect(send).toBeEnabled();
  await screen.getByRole("button", { name: "Hide replies" }).click();
  await expect(screen.getByRole("article")).toHaveCount(2);
  await screen.getByRole("button", { name: "1 reply" }).click();
  await expect(screen.getByRole("article")).toHaveCount(3);
  // The actions wait for the pointer as they do in an app.
  const picker = screen.getByRole("button", { name: "React", exact: true });
  await screen.getByRole("article", { name: "Mina" }).hover();
  await picker.click();
  await expect(screen.getByRole("menuitemcheckbox")).toHaveCount(3);
});

test.describe("a collapsed thread", () => {
  const source = `import { Comment, CommentThread, Stack } from "@lesomnus/nox";

export default function Talk() {
  return (
    <Stack padding={24}>
      <CommentThread count={1} expanded={false} onExpandedChange={() => {}}>
        <Comment author="Alex">Yes</Comment>
      </CommentThread>
    </Stack>
  );
}
`;
  test.use({ source });
  test("is shown while designing, and opens for what goes into it", async ({
    studio,
    page,
  }) => {
    const replies = studio.screen().getByRole("article");
    await expect(replies).toHaveCount(0);
    const show = layer(studio, "CommentThread").getByRole("button", {
      name: /show/i,
    });
    await show.click();
    await expect(replies).toHaveCount(1);
    await show.click();
    await expect(replies).toHaveCount(0);
    // A reply that is selected in Layers says where it is.
    await layer(studio, "Yes").click();
    const notice = page.getByRole("status", { name: "Not on the canvas" });
    await expect(notice).toContainText("is inside a collapsed thread.");
    await notice.getByRole("button", { name: "Show while designing" }).click();
    await expect(replies).toHaveCount(1);
    await expect(notice).toHaveCount(0);
    await expect(studio.selection()).toBeVisible();
    await show.click();
    await expect(notice).toBeVisible();
    await layer(studio, "CommentThread").click();
    await expect(notice).toHaveCount(0);
    await add(studio, page, "comment");
    await expect(replies).toHaveCount(2);
    expect(studio.read()).toContain("expanded={false}");
  });
});

test.describe("reactions with the state of an app", () => {
  test.use({
    source: `import { useState } from "react";
import {
  Comment,
  CommentActions,
  CommentReactions,
  ReactionPicker,
} from "@lesomnus/nox";

export default function Talk() {
  const [mine, setMine] = useState<string[]>([]);
  const toggle = (key: string) =>
    setMine((all) =>
      all.includes(key) ? all.filter((it) => it !== key) : [...all, key],
    );
  const counts: Record<string, number> = { "👍": 2 };
  for (const key of mine) counts[key] = (counts[key] ?? 0) + 1;
  return (
    <Comment
      author="Mina"
      actions={
        <CommentActions>
          <ReactionPicker
            choices={["👍", "🎉"]}
            myReactions={mine}
            onToggle={toggle}
          />
        </CommentActions>
      }
      reactions={
        <CommentReactions
          reactions={counts}
          myReactions={mine}
          onToggle={toggle}
        />
      }
    >
      Ready?
    </Comment>
  );
}
`,
  });
  test("change in Preview", async ({ studio, page }) => {
    await expect(studio.layers()).toHaveCount(4);
    await page.keyboard.press("p");
    const screen = studio.screen();
    await screen.getByRole("article").hover();
    await screen.getByRole("button", { name: "React", exact: true }).click();
    await screen
      .getByRole("menuitemcheckbox", { name: "React with 🎉" })
      .click();
    const pill = screen.getByRole("button", { name: "React with 🎉" });
    await expect(pill).toHaveText("🎉 1");
    await expect(pill).toHaveAttribute("aria-pressed", "true");
    await pill.click();
    await expect(pill).toHaveCount(0);
  });
});

test.describe("a comment with everything in it", () => {
  test.use({
    source: `import { Comment, CommentReactions, Stack } from "@lesomnus/nox";

export default function Talk() {
  return (
    <Stack padding={24}>
      <Comment
        author="Mina"
        reactions={
          <CommentReactions
            reactions={{ "👍": 2, "🎉": 1 }}
            onToggle={() => {}}
          />
        }
      >
        Hello
      </Comment>
    </Stack>
  );
}
`,
  });
  test("counts any emoji that somebody types, after the others", async ({
    studio,
    page,
  }) => {
    const source = studio.read();
    await studio
      .layers()
      .filter({ hasText: "CommentReactions" })
      .last()
      .click();
    const own = page.getByRole("textbox", {
      name: "Another name in Reactions",
    });
    await own.fill("🔥");
    await own.press("Enter");
    const more = source.replace('"🎉": 1 }', '"🎉": 1, "🔥": 1 }');
    await studio.saved(more);
    await expect(
      studio.screen().getByRole("button", { name: "React with 🔥" }),
    ).toHaveText("🔥 1");
    await expect(own).toHaveValue("");
    // One of the list goes to the end as well, although the list has it in front.
    await page.getByRole("button", { name: "Add to Reactions" }).click();
    await page.getByRole("menuitem", { name: "❤️" }).click();
    const all = more.replace('"🔥": 1 }', '"🔥": 1, "❤️": 1 }');
    await studio.saved(all);
    const count = page.getByRole("spinbutton", { name: "Reactions 🔥" });
    await count.fill("4");
    await count.press("Enter");
    await studio.saved(all.replace('"🔥": 1', '"🔥": 4'));

    for (const [name, problem] of [
      ["🔥", "🔥 is there already."],
      ["a b", "Type an emoji, or a short name without spaces."],
    ]) {
      await own.fill(name);
      await own.press("Enter");
      await expect(page.getByRole("alert")).toHaveText(problem);
    }
    await own.press("Escape");
    await expect(own).toHaveValue("");
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("offers first what a place is for", async ({ studio, page }) => {
    await layer(studio, "Hello").click();
    const insert = (slot: string) =>
      region(page, "Slots").getByRole("button", {
        name: `Insert into ${slot}`,
        exact: true,
      });
    await insert("actions").click();
    await expect(first(page)).toHaveAttribute("aria-label", "Comment actions");
    await page.keyboard.press("Enter");
    // "reactions={" is there from the start.
    await expect.poll(studio.read).toMatch(/\sactions=\{/);
    await studio.saved(studio.read());
    // Whatever somebody types still counts for more.
    await layer(studio, "Hello").click();
    await insert("avatar").click();
    await expect(first(page)).toHaveAttribute("aria-label", "Avatar");
    await page
      .getByRole("combobox", { name: "Find a component" })
      .fill("stack");
    await expect(first(page)).toHaveAttribute("aria-label", "Stack");
  });
});
