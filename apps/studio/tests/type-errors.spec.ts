import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { outsideAgent, type OutsideAgent } from "./pictures";
import { expect, test as base } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";

export default function Screen() {
  return (
    <Stack gap={8}>
      <Text>One</Text>
    </Stack>
  );
}
`;
const test = base.extend<{ outside: OutsideAgent }>({
  outside: async ({ studio, page }, use) => {
    const agent = await outsideAgent(page, {
      command: process.execPath,
      args: [resolve("apps/studio/agent/mcp.mjs")],
      env: { NOX_STUDIO_STATE_DIR: resolve(studio.file, "../state") },
    });
    await use(agent);
    await agent.close();
  },
});
// The screen does break, which is what the errors are about.
test.use({ source, types: true, logs: /total is not defined/ });

/** Hands the draft over, which is held back at first because of the errors. */
async function finish(outside: OutsideAgent) {
  while (true) {
    const done = await outside
      .use("studio_commit", { note: "Done" })
      .catch(() => undefined);
    if (done) break;
  }
}

/** Until the canvas has the code, an error leads to the list of changes. */
async function runCode(page: Page) {
  const run = page.getByRole("button", { name: "Run code" });
  await run.click();
  await expect(run).toHaveCount(0);
}

test("a draft with errors says so, and is not saved by one click", async ({
  studio,
  page,
  outside,
}) => {
  const path = await outside.ask("Show the total");
  await outside.edit(path, (id) => [
    { type: "insert_jsx", id: id("Stack"), code: "<Text>{total}</Text>" },
  ]);
  // The agent is told, and hands it over all the same.
  await outside.edit(path, (id) => [
    { type: "set", id: id("Stack"), name: "gap", value: 12 },
  ]);
  await finish(outside);

  const review = page.getByRole("region", { name: "Ready for you to review" });
  const errors = review.getByRole("group", { name: "Errors in this draft" });
  await expect(errors).toContainText("1 error in this draft");
  await expect(errors).toContainText("Cannot find name 'total'.");
  await expect(errors).toContainText(/line 7/);
  // A reload knows it too.
  await page.reload();
  await expect(errors).toContainText("Cannot find name 'total'.");
  await expect(
    review.getByRole("button", { name: "Save", exact: true }),
  ).toHaveCount(0);

  await runCode(page);
  await errors.getByRole("button").first().click();
  await expect(
    page
      .getByRole("region", { name: "Source code" })
      .locator('[data-line="7"]'),
  ).toBeInViewport();
  await expect(
    page
      .getByRole("region", { name: "Source code" })
      .locator("[data-selected=true]"),
  ).toContainText("total");

  const save = review.getByRole("button", { name: "Save with 1 error" });
  await save.click();
  await expect(review.getByRole("alert")).toContainText("may not work");
  expect(studio.read()).toBe(source);
  await review.getByRole("button", { name: "Not yet" }).click();

  // Without the element there is no error either.
  await page.getByRole("treeitem", { name: /total/ }).click();
  await page.keyboard.press("Delete");
  await expect(errors).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(errors).toHaveCount(1);
  await save.click();
  await review.getByRole("button", { name: "Save anyway" }).click();
  await expect.poll(() => studio.read()).toContain("{total}");
});

test.describe("in a long screen", () => {
  const lines = Array.from({ length: 60 }, (_, i) => `      <Text>${i}</Text>`);
  test.use({
    source: source.replace("      <Text>One</Text>", lines.join("\n")),
  });
  test("an error leads to its line, also before the code runs", async ({
    page,
    outside,
  }) => {
    const path = await outside.ask("Show the total");
    // The text gets a line of its own, where no layer starts.
    await outside.edit(path, (id) => [
      {
        type: "insert_jsx",
        id: id("Stack"),
        code: '<Text weight="semibold" size="lg" title="What all of it comes to in the end">{total}</Text>',
      },
    ]);
    await finish(outside);
    const error = page
      .getByRole("group", { name: "Errors in this draft" })
      .getByRole("button");
    await expect(error).toContainText("Cannot find name 'total'.");
    await error.click();
    const changes = page.getByRole("dialog", { name: "Changes" });
    const target = changes.locator("[data-target]");
    await expect(target).toContainText("{total}");
    await expect(target).toBeInViewport();
    await changes.getByRole("button", { name: "Close changes" }).click();

    await runCode(page);
    await error.click();
    const shown = page
      .getByRole("region", { name: "Source code" })
      .locator("[data-shown]");
    await expect(shown).toContainText("{total}");
    await expect(shown).toBeInViewport();
    // Another layer is about something else.
    await page
      .getByRole("treeitem", { name: /“0”|^Text 0|0/ })
      .first()
      .click();
    await expect(shown).toHaveCount(0);
  });
});

test.describe("with a file that uses it", () => {
  test.use({
    source: `import { Stack } from "@lesomnus/nox";
import { Row } from "./row";

export function count() {
  return 1;
}

export default function Screen() {
  return (
    <Stack gap={8}>
      <Row />
    </Stack>
  );
}
`,
    files: {
      "row.tsx": `import { Text } from "@lesomnus/nox";
import { count } from "./profile";

export function Row() {
  return <Text>{count().toFixed(1)}</Text>;
}
`,
    },
    logs: /toFixed is not a function/,
  });
  test("an error there is told with its path, and leads there", async ({
    page,
    outside,
  }) => {
    const path = await outside.ask("Count in words");
    const row = path.replace(/[^/]*$/, "row.tsx");
    const edited = await outside.edit(path, () => [
      { type: "replace_body", symbol: "count", code: '{ return "one"; }' },
    ]);
    const message = "Property 'toFixed' does not exist on type 'string'.";
    expect(edited.type_errors).toEqual([
      {
        path: row,
        line: 5,
        message: expect.stringContaining(message),
        not_in_draft: true,
      },
    ]);
    await finish(outside);
    const errors = page
      .getByRole("region", { name: "Ready for you to review" })
      .getByRole("group", { name: "Errors in this draft" });
    await expect(errors).toContainText("1 error with this draft");
    await expect(errors).toContainText(`${row}, line 5, not in this draft`);
    await errors.getByRole("button").click();
    await expect(page.locator(".save-state")).toContainText("row.tsx");
    await expect(
      page
        .getByRole("region", { name: "Source code" })
        .locator('[data-line="5"]'),
    ).toBeInViewport();
  });
});

test.describe("with a style sheet", () => {
  test.use({
    source: `import { Button } from "@lesomnus/nox";
import styles from "./card.module.css";

export default function Screen() {
  return (
    <main className={styles.card}>
      <Button>Go</Button>
    </main>
  );
}
`,
    files: { "card.module.css": ".card {\n  gap: 4px;\n}\n" },
  });
  for (const first of ["the sheet", "the code"])
    test(`errors stay when a draft changes both, ${first} first`, async ({
      page,
      outside,
    }) => {
      const path = await outside.ask("Make it work");
      const sheet = path.replace(/[^/]*$/, "card.module.css");
      const asked = outside.use("studio_request_scope", {
        reason: "It is there.",
        targets: [{ path: sheet }],
      });
      await page.getByRole("button", { name: "Allow", exact: true }).click();
      expect((await asked).answer).toBe("approved");

      const edits = [
        () =>
          outside.edit(sheet, () => [
            { type: "set", id: "r0", name: "gap", value: 18 },
          ]),
        () =>
          outside.edit(path, (id) => [
            {
              type: "set_attribute",
              id: id("Button"),
              name: "onClick",
              code: "(n: number) => n",
            },
          ]),
      ];
      if (first === "the code") edits.reverse();
      for (const edit of edits) await edit();
      // It is told of them once, and hands the draft over all the same.
      expect(
        await outside.refused("studio_commit", { note: "Done" }),
      ).toContain("type errors");
      await outside.use("studio_commit", { note: "Done" });

      const review = page.getByRole("region", {
        name: "Ready for you to review",
      });
      const errors = review.getByRole("group", {
        name: "Errors in this draft",
      });
      await expect(errors).toContainText("1 error in this draft");
      await expect(errors).toContainText("is not assignable to type");
      await expect(
        review.getByRole("button", { name: "Save with 1 error" }),
      ).toBeVisible();
      await expect(
        review.getByRole("button", { name: "Save", exact: true }),
      ).toHaveCount(0);
    });
});
