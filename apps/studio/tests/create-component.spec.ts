import type { Page } from "@playwright/test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { relative } from "node:path";
import { expect, test, type Studio } from "./studio";

const source = `import { useState } from "react";
import { Box, Button, Stack, Text } from "@lesomnus/nox";

export default function Screen({ title = "Orders" }: { title?: string }) {
  const [count, setCount] = useState(3);
  return (
    <Stack padding={20} gap={12}>
      <Text weight="bold">{title}</Text>
      <Box padding={8}>
        <Text>{count}</Text>
      </Box>
      <Button onClick={() => setCount(4)}>More</Button>
    </Stack>
  );
}
`;
test.use({ source });

const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Create component" });
/** Asks for a component made of the selection, through the context menu. */
async function create(studio: Studio, page: Page, text: string, name: string) {
  await studio.click(studio.screen().getByText(text, { exact: true }), {
    button: "right",
  });
  await page.getByRole("menuitem", { name: "Create component…" }).click();
  await dialog(page).getByLabel("Name").fill(name);
}
const submit = (page: Page) =>
  dialog(page).getByRole("button", { name: "Create component" }).click();

test("a part of a screen becomes a component in a file of its own", async ({
  studio,
  page,
}) => {
  const file = studio.file.replace("profile.tsx", "order-count.tsx");
  try {
    await studio.selectLayer(1);
    await studio
      .layers()
      .nth(2)
      .click({ modifiers: ["Shift"] });
    await page.keyboard.press("Control+/");
    await page
      .getByRole("combobox", { name: "Find an action" })
      .fill("create component");
    await page.keyboard.press("Enter");
    await dialog(page).getByLabel("Name").fill("order count");
    await expect(dialog(page)).toContainText(
      `Creates OrderCount in ${relative(".", file)}.`,
    );
    await submit(page);
    await expect(dialog(page)).toHaveCount(0);
    const saved = source
      .replace("{ Box, Button, Stack, Text }", "{ Button, Stack }")
      .replace(
        'from "@lesomnus/nox";\n',
        'from "@lesomnus/nox";\nimport { OrderCount } from "./order-count";\n',
      )
      .replace(
        /<Text weight[\s\S]*<\/Box>/,
        "<OrderCount title={title} count={count} />",
      );
    await studio.saved(saved);
    expect(readFileSync(file, "utf8"))
      .toBe(`import { Box, Text } from "@lesomnus/nox";

export function OrderCount({ title, count }: { title: string; count: number }) {
  return (
    <>
      <Text weight="bold">{title}</Text>
      <Box padding={8}>
        <Text>{count}</Text>
      </Box>
    </>
  );
}
`);
    // The canvas shows the same, and the instance is selected.
    await expect(studio.screen().getByText("Orders")).toBeVisible();
    await expect(studio.screen().getByText("3")).toBeVisible();
    await expect(studio.layers()).toHaveCount(3);
    await expect(
      page.locator('[role="treeitem"][aria-selected="true"]'),
    ).toContainText("OrderCount");
    await studio.click(studio.screen().getByRole("button", { name: "More" }));
    await studio.click(studio.screen().getByText("Orders"));
    await studio.button("Edit component").click();
    await expect(
      page.getByRole("navigation", { name: "Open component" }),
    ).toContainText("OrderCountUsed in 1 place");
    await page.getByRole("button", { name: "Close component" }).click();
    await expect(studio.layers()).toHaveCount(3);
    await expect(
      page.locator('[role="treeitem"][aria-selected="true"]'),
    ).toContainText("OrderCount");
    await studio.loaded();
    // One step takes both back, and brings both again.
    const part = readFileSync(file, "utf8");
    await page.keyboard.press("Control+z");
    await studio.saved(source);
    expect(existsSync(file)).toBe(false);
    await expect(studio.screen().getByText("Orders")).toBeVisible();
    await page.keyboard.press("Control+Shift+z");
    await studio.saved(saved);
    expect(readFileSync(file, "utf8")).toBe(part);
    await expect(studio.screen().getByText("Orders")).toBeVisible();
    // Whatever was written since is not thrown away.
    writeFileSync(file, `${part}// Mine\n`);
    await page.keyboard.press("Control+z");
    const question = page.getByRole("dialog", {
      name: "order-count.tsx was changed after it was created",
    });
    await expect(question).toContainText("the screen has no place for");
    await question
      .getByRole("button", { name: "Undo and keep order-count.tsx" })
      .click();
    await studio.saved(source);
    await expect(question).toHaveCount(0);
    await expect(page.getByText("order-count.tsx stays")).toBeVisible();
    expect(existsSync(file)).toBe(true);

    await studio.selectLayer(1);
    await page.locator(".viewport").focus();
    await page.keyboard.press("Control+/");
    await page
      .getByRole("combobox", { name: "Find an action" })
      .fill("create component");
    await page.keyboard.press("Enter");
    await dialog(page).getByLabel("Name").fill("OrderCount");
    await submit(page);
    await expect(dialog(page).getByRole("alert")).toContainText(
      "order-count.tsx exists already",
    );
    expect(studio.read()).toBe(source);
  } finally {
    rmSync(file, { force: true });
  }
});

/** Makes the box with the number a component in a file of its own, and returns that. */
async function createCount(studio: Studio, page: Page) {
  const file = studio.file.replace("profile.tsx", "count.tsx");
  await create(studio, page, "3", "Count");
  await submit(page);
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(studio.read).toContain("<Count count={count} />");
  await studio.saved(studio.read());
  return file;
}
const bar = (page: Page) =>
  page.getByRole("navigation", { name: "Open component" });

test("undo goes back through what was changed inside a new component", async ({
  studio,
  page,
}) => {
  const file = await createCount(studio, page);
  const created = readFileSync(file, "utf8");
  const saved = studio.read();
  await studio.button("Edit component").click();
  await expect(bar(page)).toContainText("Count");
  await studio.loaded();
  await studio.selectLayer(0);
  await studio.field("padding").fill("30");
  await studio.field("padding").press("Enter");
  const changed = created.replace("padding={8}", "padding={30}");
  await expect.poll(() => readFileSync(file, "utf8")).toBe(changed);
  await studio.button("Close component").click();
  await expect(bar(page)).toHaveCount(0);
  await studio.loaded();

  await page.keyboard.press("Control+z");
  const notice = page.getByRole("status", { name: "Undo and redo" });
  await expect(notice).toContainText("“Create component Count” has to wait");
  await expect(notice).toContainText(
    "The next step is “Set padding on Box” in count.tsx.",
  );
  expect(studio.read()).toBe(saved);
  expect(readFileSync(file, "utf8")).toBe(changed);
  await notice.getByRole("button", { name: "Open count.tsx and undo" }).click();
  await expect.poll(() => readFileSync(file, "utf8")).toBe(created);
  await expect(bar(page)).toContainText("Count");
  await studio.loaded();
  // It is the same as at first now, so it goes away, although this window has it open.
  await studio.button("Close component").click();
  await expect(bar(page)).toHaveCount(0);
  await studio.loaded();
  await page.keyboard.press("Control+z");
  await studio.saved(source);
  expect(existsSync(file)).toBe(false);
  // Both come back.
  await page.keyboard.press("Control+Shift+z");
  await studio.saved(saved);
  expect(readFileSync(file, "utf8")).toBe(created);
  await page.keyboard.press("Control+Shift+z");
  await notice.getByRole("button", { name: "Open count.tsx and redo" }).click();
  await expect.poll(() => readFileSync(file, "utf8")).toBe(changed);
});

test("undo of a component that somebody changed brings its content back", async ({
  studio,
  page,
}) => {
  const file = await createCount(studio, page);
  const created = readFileSync(file, "utf8");
  const saved = studio.read();
  const changed = created
    .replace("padding={8}", "padding={30}")
    .replace("<Text>{count}</Text>", "<Text>{count} orders</Text>");
  writeFileSync(file, changed);
  const question = page.getByRole("dialog", {
    name: "count.tsx was changed after it was created",
  });
  await page.keyboard.press("Control+z");
  await expect(question).toContainText(
    "goes back into the screen as it is now",
  );
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(question).toHaveCount(0);
  expect(studio.read()).toBe(saved);
  await page.keyboard.press("Control+z");
  await question
    .getByRole("button", { name: "Put it back into the screen" })
    .click();
  await studio.saved(
    source
      .replace("padding={8}", "padding={30}")
      .replace("<Text>{count}</Text>", "<Text>{count} orders</Text>"),
  );
  await expect(question).toHaveCount(0);
  expect(existsSync(file)).toBe(false);
  await expect(studio.screen().getByText("3 orders")).toBeVisible();
  await page.keyboard.press("Control+Shift+z");
  await studio.saved(saved);
  expect(readFileSync(file, "utf8")).toBe(changed);
});

test("a step in a file that somebody else put back is not offered", async ({
  studio,
  page,
}) => {
  test.setTimeout(120_000);
  const file = await createCount(studio, page);
  const other = await studio.another();
  const window = other.page;
  await other.layers().filter({ hasText: "Count" }).click();
  await other.button("Edit component").click();
  await expect(bar(window)).toContainText("Count");
  await other.loaded();
  await other.selectLayer(0);
  await other.field("padding").fill("30");
  await other.field("padding").press("Enter");
  await expect.poll(() => readFileSync(file, "utf8")).toContain("padding={30}");
  await other.button("Close component").click();
  await expect(bar(window)).toHaveCount(0);
  await other.loaded();

  await studio.loaded();
  await page.keyboard.press("Control+z");
  await page
    .getByRole("button", { name: "Put it back into the screen" })
    .click();
  const back = source.replace("padding={8}", "padding={30}");
  await studio.saved(back);
  await other.saved(back);
  await window.keyboard.press("Control+z");
  const notice = window.getByRole("status", { name: "Undo and redo" });
  await expect(notice).toContainText("“Set padding on Box” cannot be undone");
  await expect(notice).toContainText("count.tsx was deleted since.");
  await expect(notice.getByRole("button")).toHaveCount(1);
  await window.keyboard.press("h");
  const entry = window
    .getByRole("listitem")
    .filter({ hasText: "Set padding on Box" });
  const reason = entry.getByText("Cannot be undone: its file was deleted");
  await window.setViewportSize({ width: 700, height: 600 });
  await expect(reason).toBeVisible();
  // All of it can be read.
  expect(await reason.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  await expect(
    entry.getByRole("button", { name: "Undo", exact: true }),
  ).toHaveCount(0);
  await window.context().close();
});

test("History takes a new component back and brings it again", async ({
  studio,
  page,
}) => {
  const file = await createCount(studio, page);
  const saved = studio.read();
  const created = readFileSync(file, "utf8");
  await page.keyboard.press("h");
  const entry = page
    .getByRole("listitem")
    .filter({ hasText: "Create component Count" });
  await entry.getByRole("button", { name: "Undo", exact: true }).click();
  await studio.saved(source);
  expect(existsSync(file)).toBe(false);
  await expect(studio.screen().getByText("3", { exact: true })).toBeVisible();
  await entry.getByRole("button", { name: "Redo", exact: true }).click();
  await studio.saved(saved);
  expect(readFileSync(file, "utf8")).toBe(created);
  await studio.loaded();
  // One that changed since asks here as well.
  writeFileSync(file, created.replace("padding={8}", "padding={30}"));
  await entry.getByRole("button", { name: "Undo", exact: true }).click();
  await page
    .getByRole("button", { name: "Put it back into the screen" })
    .click();
  await studio.saved(source.replace("padding={8}", "padding={30}"));
  expect(existsSync(file)).toBe(false);
});

test("a component can stay in the file of the screen", async ({
  studio,
  page,
}) => {
  await create(studio, page, "3", "Amount");
  await dialog(page).getByText("This file").click();
  await expect(dialog(page)).toContainText("Creates Amount in profile.tsx.");
  await submit(page);
  await expect(dialog(page)).toHaveCount(0);
  await studio.saved(
    source.replace(/<Box[\s\S]*<\/Box>/, "<Amount count={count} />") +
      `
function Amount({ count }: { count: number }) {
  return (
    <Box padding={8}>
      <Text>{count}</Text>
    </Box>
  );
}
`,
  );
  await expect(
    page.locator('[role="treeitem"][aria-selected="true"]'),
  ).toHaveText(/Amount/);
  await expect(studio.screen().getByText("3")).toBeVisible();
});

test("a handler stays on the screen", async ({ studio, page }) => {
  await create(studio, page, "More", "more button");
  await dialog(page).getByText("This file").click();
  await submit(page);
  await expect(dialog(page)).toHaveCount(0);
  await studio.saved(
    source.replace(
      "<Button onClick={() => setCount(4)}>More</Button>",
      "<MoreButton onClick={() => setCount(4)} />",
    ) +
      `
function MoreButton({ onClick }: { onClick: () => void }) {
  return <Button onClick={onClick}>More</Button>;
}
`,
  );
  await expect(studio.screen().getByText("3")).toBeVisible();
});

test.describe("with more on the screen", () => {
  const more = source
    .replace("const [count", 'const total = Object("More");\n  const [count')
    .replace(
      "      <Button",
      `      {/* Only for some */}
      {count > 2 && <Text>Many</Text>}
      <Button`,
    )
    .replace(">More<", " title={total}>More<");
  test.use({ source: more });

  test("a comment and a condition go along", async ({ studio, page }) => {
    await studio.selectLayer(2);
    await studio
      .layers()
      .nth(4)
      .click({ modifiers: ["Shift"] });
    await page.keyboard.press("Control+/");
    const find = page.getByRole("combobox", { name: "Find an action" });
    await find.fill("create component");
    await page.keyboard.press("Enter");
    await dialog(page).getByLabel("Name").fill("Amount");
    await dialog(page).getByText("This file").click();
    await submit(page);
    await expect(dialog(page)).toHaveCount(0);
    await studio.saved(
      more.replace(
        /<Box padding[\s\S]*Many<\/Text>}/,
        "<Amount count={count} />",
      ) +
        `
function Amount({ count }: { count: number }) {
  return (
    <>
      <Box padding={8}>
        <Text>{count}</Text>
      </Box>
      {/* Only for some */}
      {count > 2 && <Text>Many</Text>}
    </>
  );
}
`,
    );
    await expect(studio.screen().getByText("Many")).toBeVisible();
  });

  test("says what is in the way", async ({ studio, page }) => {
    // Elements that are not neighbours.
    await studio.selectLayer(1);
    await studio
      .layers()
      .nth(5)
      .click({ modifiers: ["Control"] });
    await page.keyboard.press("Control+/");
    const find = page.getByRole("combobox", { name: "Find an action" });
    await find.fill("create component");
    const option = page.getByRole("option", { name: "Create component…" });
    await expect(option).toHaveAttribute("aria-disabled", "true");
    await expect(option).toContainText(
      "Select elements that are next to each other.",
    );
    await page.keyboard.press("Escape");

    // A right click on one of several is about all of them, and says the same.
    await studio.layers().nth(5).click({ button: "right" });
    await expect(
      page.getByRole("menuitem", { name: "Create component…" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("menuitem", {
        name: "Select elements that are next to each other.",
      }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await studio.selectLayer(1);
    await create(studio, page, "More", "more");
    await submit(page);
    await expect(dialog(page).getByRole("alert")).toContainText(
      "Studio cannot work out the type of total. Give it one in the source, e.g. const total: number = …",
    );
    // The same for the other place.
    await dialog(page).getByText("This file").click();
    await expect(dialog(page).getByRole("alert")).toHaveCount(0);
    await submit(page);
    await expect(dialog(page).getByRole("alert")).toContainText(
      "Studio cannot work out the type of total.",
    );
    for (const [name, problem] of [
      ["Screen", "Screen already means something else in this file."],
      ["3 items", "Start with a letter."],
      ["주문", "Use at least one letter from A to Z."],
    ]) {
      await dialog(page).getByLabel("Name").fill(name);
      await submit(page);
      await expect(dialog(page).getByRole("alert")).toContainText(problem);
    }
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    expect(studio.read()).toBe(more);
    expect(existsSync(studio.file.replace("profile.tsx", "more.tsx"))).toBe(
      false,
    );
  });
});

test.describe("in a file that writes the endings of its modules", () => {
  const card = `import { Text } from '@lesomnus/nox'

export function Card({ title }: { title: string }) {
  return <Text>{title}</Text>
}
`;
  const own = `import { Stack } from '@lesomnus/nox'
import { Card } from './card.js'

export type Tone = 'calm' | 'loud'
export default function Screen({ tone = 'calm' }: { tone?: Tone }) {
  return (
    <Stack gap={8}>
      <Card title={tone} />
    </Stack>
  )
}
`;
  test.use({ source: own, files: { "card.tsx": card } });
  test("both files write them", async ({ studio, page }) => {
    const file = studio.file.replace("profile.tsx", "hint-card.tsx");
    await create(studio, page, "calm", "Hint card");
    await submit(page);
    await expect(dialog(page)).toHaveCount(0);
    await expect
      .poll(studio.read)
      .toContain("import { HintCard } from './hint-card.js'\n");
    expect(readFileSync(file, "utf8")).toContain(
      "import { Card } from './card.js'\nimport type { Tone } from './profile.js'\n",
    );
    await expect(studio.screen().getByText("calm")).toBeVisible();
  });
});

test.describe("in an app with a folder for its components", () => {
  const part = (name: string) =>
    `export function ${name}() {\n  return <p>${name}</p>;\n}\n`;
  const screen = `import { Stack, Text } from "@lesomnus/nox";
import { Note } from "./parts/note";
import { Star } from "./parts/star";

export default function Screen() {
  return (
    <Stack>
      <Text>Orders</Text>
      <Stack gap={8}>
        <Note />
        <Star />
      </Stack>
    </Stack>
  );
}
`;
  test.use({
    types: true,
    source: screen,
    files: { "parts/note.tsx": part("Note"), "parts/star.tsx": part("Star") },
  });
  test("a new one goes there, or next to the screen", async ({
    studio,
    page,
  }) => {
    const folder = studio.file.replace("profile.tsx", "");
    const own = `${relative(".", folder)}/`;
    await studio.layers().filter({ hasText: "Stack" }).nth(1).click();
    await page.keyboard.press("Control+/");
    await page
      .getByRole("combobox", { name: "Find an action" })
      .fill("create component");
    await page.keyboard.press("Enter");
    await dialog(page).getByLabel("Name").fill("Marks");
    await expect(dialog(page)).toContainText(
      `Creates Marks in ${own}parts/marks.tsx.`,
    );
    await dialog(page).getByRole("radio", { name: "Next to this one" }).check();
    await expect(dialog(page)).toContainText(
      `Creates Marks in ${own}marks.tsx.`,
    );
    await dialog(page).getByRole("radio", { name: "With the others" }).check();
    await submit(page);
    await expect(dialog(page)).toHaveCount(0);
    const saved = screen
      .replace(
        /import \{ Note[\s\S]*star";/,
        'import { Marks } from "./parts/marks";',
      )
      .replace(/<Stack gap[\s\S]*?<\/Stack>/, "<Marks />");
    await studio.saved(saved);
    const file = `${folder}parts/marks.tsx`;
    expect(readFileSync(file, "utf8"))
      .toBe(`import { Stack } from "@lesomnus/nox";
import { Note } from "./note";
import { Star } from "./star";

export function Marks() {
  return (
    <Stack gap={8}>
      <Note />
      <Star />
    </Stack>
  );
}
`);
    await expect(studio.screen().getByText("Star")).toBeVisible();
    // What was changed there since comes back with it.
    const now = readFileSync(file, "utf8").replace("gap={8}", "gap={16}");
    writeFileSync(file, now);
    await page.keyboard.press("Control+z");
    await page
      .getByRole("button", { name: "Put it back into the screen" })
      .click();
    await studio.saved(screen.replace("gap={8}", "gap={16}"));
    expect(existsSync(file)).toBe(false);
  });
});

test.describe("an item of a list", () => {
  const list = `import { List, ListItem, Stack } from "@lesomnus/nox";

export default function Screen() {
  return (
    <Stack padding={24}>
      <List>
        <ListItem title="Ada" />
      </List>
    </Stack>
  );
}
`;
  test.use({ source: list });
  test("says before it asks for a name why it is no component", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(2);
    await studio.layers().nth(2).click({ button: "right" });
    await expect(
      page.getByRole("menuitem", { name: "Create component…" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("menuitem", { name: /^List only takes ListItem/ }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    // The list itself can be one.
    await studio.layers().nth(1).click({ button: "right" });
    await expect(
      page.getByRole("menuitem", { name: "Create component…" }),
    ).toBeEnabled();
  });
});
