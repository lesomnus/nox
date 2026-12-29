import { expect, test } from "./studio";

const source = `import { Grid, Stack, Text } from "@lesomnus/nox";
const narrow = 300;
export default () => (
  <Stack padding={20} gap={12}>
    <Stack direction="row" gap={16}>
      <Text>One</Text>
      <Text>Two</Text>
    </Stack>
    <Grid
      columns={["1fr", "2fr"]}
      gap={8}
      below={[
        { width: 480, columns: 1 },
        { width: narrow, gap: 0 },
      ]}
    >
      <Text>A</Text>
      <Text>B</Text>
    </Grid>
  </Stack>
);
`;
test.use({ source });

test("breakpoints are added, edited and removed", async ({ studio, page }) => {
  await studio.selectLayer(1);
  await studio.button("Add breakpoint").click();
  let now = source.replace(
    '<Stack direction="row" gap={16}>',
    '<Stack direction="row" gap={16} below={{ width: 640 }}>',
  );
  await studio.saved(now);
  const rule = page.getByRole("group", { name: "Below 640" });
  await rule.getByRole("button", { name: "Add override, below 640" }).click();
  await page.getByRole("menuitem", { name: "Direction" }).click();
  now = now.replace("{ width: 640 }", '{ width: 640, direction: "row" }');
  await studio.saved(now);
  await studio.choose("rule 1 direction", "column");
  now = now.replace('640, direction: "row"', '640, direction: "column"');
  await studio.saved(now);
  await studio.field("rule 1 width").fill("400");
  await studio.field("rule 1 width").press("Enter");
  now = now.replace("width: 640", "width: 400");
  await studio.saved(now);
  await page.getByRole("button", { name: "Reset Direction" }).last().click();
  now = now.replace(', direction: "column"', "");
  await studio.saved(now);
  await studio.button("Remove rule: below 400").click();
  await studio.saved(source);
});

test("the sizes of tracks are edited, also those of a rule", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(4);
  const columns = page.getByRole("group", { name: "Columns" });
  await columns
    .getByRole("spinbutton", { name: "columns track 2" })
    .fill("3fr");
  await page.keyboard.press("Enter");
  let now = source.replace('"2fr"', '"3fr"');
  await studio.saved(now);
  await columns.getByRole("button", { name: "Add column" }).click();
  now = now.replace('"3fr"]', '"3fr", "1fr"]');
  await studio.saved(now);
  await columns.getByRole("button", { name: "Remove column 1" }).click();
  now = now.replace('["1fr", ', "[");
  await studio.saved(now);
  await columns.getByRole("button", { name: "Equal" }).click();
  now = now.replace('columns={["3fr", "1fr"]}', "columns={2}");
  await studio.saved(now);
  // What code computes is locked, and the rest of the same rule is not.
  await expect(
    page
      .getByRole("group", { name: "Below a computed width" })
      .getByRole("button", { name: "narrow" }),
  ).toBeVisible();
  await studio.field("rule 2 gap").fill("4");
  await studio.field("rule 2 gap").press("Enter");
  await studio.saved(now.replace("gap: 0", "gap: 4"));
});

test("an edit in a narrow frame can be for narrow layers only", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  const applies = page.getByRole("region", { name: "Applies to" });
  await expect(applies).toHaveCount(0);
  await page.getByRole("button", { name: "Compare widths" }).click();
  await studio.loaded();
  await studio.click(studio.node(1, 0));
  await studio.selectLayer(1);
  await applies.getByRole("radio", { name: "Below 320" }).click();
  await page.getByRole("radio", { name: "Column", exact: true }).click();
  let now = source.replace(
    '<Stack direction="row" gap={16}>',
    '<Stack direction="row" gap={16} below={{ width: 320, direction: "column" }}>',
  );
  await studio.saved(now);
  const direction = (frame: number) =>
    studio
      .node(1, frame)
      .evaluate((node) => getComputedStyle(node as never).flexDirection);
  await expect.poll(() => direction(0)).toBe("column");
  await expect.poll(() => direction(1)).toBe("row");
  await studio.field("gap").fill("4");
  await studio.field("gap").press("Enter");
  // Now the line has no room for it.
  now = now.replace(
    '<Stack direction="row" gap={16} below={{ width: 320, direction: "column" }}>',
    '<Stack\n      direction="row"\n      gap={16}\n      below={{ width: 320, direction: "column", gap: 4 }}\n    >',
  );
  await studio.saved(now);
  // A property that no rule can have is for every width.
  await applies.getByRole("radio", { name: "All widths" }).click();
  await expect(studio.field("gap")).toHaveValue("16");
  await expect(
    page.getByRole("radio", { name: "Row", exact: true }),
  ).toBeChecked();
});

test.describe("a page that is never wider than its column", () => {
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";
import styles from "./page.module.css";

export default function Page() {
  return (
    <div className={styles.page}>
      <Stack
        direction="row"
        gap={16}
        padding={8}
        className={styles.row}
        below={[
          { width: 750, direction: "column" },
          { width: 400, gap: 4 },
        ]}
      >
        <Text>One</Text>
        <Text>Two</Text>
      </Stack>
      <section className={styles.grid}>
        <p>A</p>
        <p>B</p>
        <p>C</p>
      </section>
    </div>
  );
}
`,
    files: {
      "page.module.css": `.page {
  max-width: 720px;
  margin: 0 auto;
}
.grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
}
.row {
  color: red;
}
@media (max-width: 640px) {
  .row {
    color: blue;
  }
  .grid {
    grid-template-columns: 1fr;
  }
}
`,
    },
  });
  test("a rule says whose width it is about, and if it always applies", async ({
    studio,
    page,
  }) => {
    const widen = (width: string) =>
      page
        .getByRole("radiogroup", { name: "Frame width" })
        .first()
        .getByRole("radio", { name: width, exact: true })
        .click();
    await widen("960");
    await studio.layers().filter({ hasText: "Stack" }).first().click();
    const rule = page.getByRole("group", { name: "Below 750", exact: true });
    await expect(rule).toContainText(
      "Below 750px of this Stack’s own width (now 704px), not of the screen",
    );
    await expect(rule.getByRole("note")).toHaveText(
      "Always applies: this Stack is never wider than 704px.",
    );
    const other = page.getByRole("group", { name: "Below 400", exact: true });
    await expect(other).toContainText("Below 400px of this Stack’s own width");
    await expect(other.getByRole("note")).toHaveCount(0);
    await expect(
      page
        .locator(".field-conditions")
        .filter({ hasText: "the rule with column wins here" }),
    ).toHaveCount(1);
    // One narrow frame cannot show it, so a hidden wide one is measured.
    await widen("320");
    await expect(rule).toContainText("(now 304px)");
    await expect(rule.getByRole("note")).toHaveText(/never wider than 704px/);
    await expect(other.getByRole("note")).toHaveCount(0);

    await rule.getByRole("button", { name: "Add override, below 750" }).click();
    await page.getByRole("menuitem", { name: "Padding…" }).click();
    await expect(rule).toContainText("A breakpoint cannot change the padding");
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/own-width.png` });
    const add = page.getByRole("button", {
      name: "Add padding to .row up to 640px",
    });
    await expect(add).toBeEnabled({ timeout: 30_000 });
    await rule.getByRole("button", { name: "Go to .row up to 640px" }).click();
    await expect(add).toBeFocused();

    await studio.layers().filter({ hasText: "section" }).first().click();
    const more = page.getByRole("button", { name: "More layout properties" });
    if (await more.count()) await more.click();
    const columns = page.getByRole("textbox", {
      name: "Grid template columns",
    });
    await expect(columns).toHaveAttribute("placeholder", "1 column");
    await widen("960");
    await expect(columns).toHaveAttribute("placeholder", "3 equal columns");
  });
});
