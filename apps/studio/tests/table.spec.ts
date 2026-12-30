import type { Page } from "@playwright/test";
import { expect, test } from "./studio";

const line = (cells: string[], pad: string, [row, cell]: string[]) =>
  `${pad}<${row}>\n${cells.map((c) => `${pad}  <${cell}>${c}</${cell}>\n`).join("")}${pad}</${row}>\n`;
const nox = (head: string[], ...rows: string[][]) => `import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@lesomnus/nox";

export default function Screen() {
  return (
    <Table aria-label="Records">
      <TableHeader>
${line(head, "        ", ["TableRow", "TableHead"])}      </TableHeader>
      <TableBody>
${rows.map((r) => line(r, "        ", ["TableRow", "TableCell"])).join("")}      </TableBody>
    </Table>
  );
}
`;
const plain = (
  head: string[],
  ...rows: string[][]
) => `export default function Screen() {
  return (
    <table>
      <thead>
${line(head, "        ", ["tr", "th"])}      </thead>
      <tbody>
${rows.map((r) => line(r, "        ", ["tr", "td"])).join("")}      </tbody>
    </table>
  );
}
`;
const layer = (page: Page, text: string) =>
  page.getByRole("treeitem").filter({ hasText: text });
/** With the menu of the layer. */
async function choose(page: Page, text: string, action: string) {
  await layer(page, text).click({ button: "right" });
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

for (const [name, table] of [
  ["Nox", nox],
  ["HTML", plain],
] as const)
  test.describe(`a table of ${name}`, () => {
    const source = table(["Name", "City"], ["Ada", "Paris"], ["Bo", "Oslo"]);
    test.use({ source });

    test("grows and shrinks by rows and columns", async ({ studio, page }) => {
      await choose(page, "Paris", "Add row below");
      const row = table(
        ["Name", "City"],
        ["Ada", "Paris"],
        ["Value", "Value"],
        ["Bo", "Oslo"],
      );
      await studio.saved(row);
      await page.keyboard.press("Control+z");
      await studio.saved(source);

      await choose(page, "Paris", "Select all cells of this column");
      await expect(
        page.locator('[role=treeitem][aria-selected="true"]'),
      ).toHaveText([/City/, /Paris/, /Oslo/]);
      await layer(page, "Ada").click();
      // The header is one of them, and leads to the others as well.
      await choose(page, "City", "Select all cells of this column");
      await expect(
        page.locator('[role=treeitem][aria-selected="true"]'),
      ).toHaveText([/City/, /Paris/, /Oslo/]);
      // One that is among several keeps them, so another one comes first.
      await layer(page, "Name").click();
      await choose(page, "Ada", "Select all cells of this row");
      await expect(
        page.locator('[role=treeitem][aria-selected="true"]'),
      ).toHaveText([/Ada/, /Paris/]);
      await layer(page, "City").click();
      await choose(page, "Ada", "Select all cells");
      await expect(
        page.locator('[role=treeitem][aria-selected="true"]'),
      ).toHaveCount(4);
      await layer(page, "City").click();

      await choose(page, "Paris", "Add column before");
      await studio.saved(
        table(
          ["Name", "Column 3", "City"],
          ["Ada", "Value", "Paris"],
          ["Bo", "Value", "Oslo"],
        ),
      );
      await page.keyboard.press("Control+z");
      await studio.saved(source);

      await choose(page, "Ada", "Remove column");
      await studio.saved(table(["City"], ["Paris"], ["Oslo"]));
      await page.keyboard.press("Control+z");
      await studio.saved(source);

      await choose(page, "Ada", "Remove row");
      await studio.saved(table(["Name", "City"], ["Bo", "Oslo"]));
    });

    test("has its commands in the inspector", async ({ studio, page }) => {
      const tools = page.getByRole("region", { name: "Table", exact: true });
      await studio.selectLayer(0);
      await tools.getByRole("button", { name: "Add column" }).click();
      const wide = table(
        ["Name", "City", "Column 3"],
        ["Ada", "Paris", "Value"],
        ["Bo", "Oslo", "Value"],
      );
      await studio.saved(wide);
      await tools.getByRole("button", { name: "Add row" }).click();
      await studio.saved(
        table(
          ["Name", "City", "Column 3"],
          ["Ada", "Paris", "Value"],
          ["Bo", "Oslo", "Value"],
          ["Value", "Value", "Value"],
        ),
      );
      // The header stays one row. What is below it is the first of the others.
      await layer(page, "City").click();
      await expect(tools.getByRole("button", { name: "above" })).toHaveCount(0);
      await tools.getByRole("button", { name: "Add row below" }).click();
      await expect
        .poll(studio.read)
        .toContain(
          table(
            ["Name", "City", "Column 3"],
            ["Value", "Value", "Value"],
            ["Ada", "Paris", "Value"],
          ).slice(-420, -60),
        );
    });
  });

test.describe("cells of several columns", () => {
  const source = nox(["Name", "City"], ["Ada", "Paris"]).replace(
    "      </TableBody>",
    `        <TableRow>
          <TableCell colSpan={2}>All of them</TableCell>
        </TableRow>
      </TableBody>`,
  );
  test.use({ source });
  test("get wider and narrower with the table", async ({ studio, page }) => {
    await choose(page, "Paris", "Add column after");
    await expect.poll(studio.read).toContain("colSpan={3}>All of them");
    await page.keyboard.press("Control+z");
    await studio.saved(source);
    await choose(page, "Paris", "Remove column");
    await studio.saved(nox(["Name"], ["Ada"], ["All of them"]));
    // Nothing would be left of it.
    await choose(page, "Ada", "Remove column");
    await expect(page.getByRole("status")).toContainText("only column");
  });
});

test.describe("rows of a list", () => {
  const source = nox(["Name"], ["{row}"])
    .replace(
      "        <TableRow>\n          <TableCell>{row}",
      "        {rows.map((row) => (\n          <TableRow key={row}>\n            <TableCell>{row}",
    )
    .replace(
      "</TableCell>\n        </TableRow>\n",
      "</TableCell>\n          </TableRow>\n        ))}\n",
    )
    .replace("  return (\n", '  const rows = ["Ada", "Bo"];\n  return (\n');
  test.use({ source });
  test("get the column as well, after a question", async ({ studio, page }) => {
    await layer(page, "Name").click();
    const tools = page.getByRole("region", { name: "Table", exact: true });
    await tools.getByRole("button", { name: "Add column after" }).click();
    const question = page.getByRole("dialog");
    await expect(question).toBeVisible();
    await question.getByRole("button").last().click();
    await studio.saved(
      source
        .replace(
          "<TableHead>Name</TableHead>\n",
          "<TableHead>Name</TableHead>\n          <TableHead>Column 2</TableHead>\n",
        )
        .replace(
          "<TableCell>{row}</TableCell>\n",
          "<TableCell>{row}</TableCell>\n            <TableCell>Value</TableCell>\n",
        ),
    );
    await expect(studio.screen().getByRole("cell")).toHaveCount(4);
  });
});

test.describe("a table with rows from a list", () => {
  const source = `const people = ["Ada", "Bo"];
export default function Screen() {
  return (
    <table>
      <tbody>
        <tr>
          <td>Total</td>
        </tr>
        {people.map((name) => (
          <tr key={name}>
            <td>{name}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
`;
  test.use({ source });

  test("says that all rows go away with the one that makes them", async ({
    studio,
    page,
  }) => {
    const rows = page.getByRole("treeitem").filter({ hasText: /^tr/ });
    await rows.nth(1).click({ button: "right" });
    const menu = page.getByRole("menuitem");
    await expect(menu.filter({ hasText: /^Remove row$/ })).toHaveCount(0);
    await menu.filter({ hasText: "Remove all rows" }).click();
    const dialog = page.getByRole("dialog", {
      name: "This removes all 2 rows",
    });
    await expect(dialog).toContainText("the whole list goes away");
    expect(studio.read()).toBe(source);
    await dialog.getByRole("button", { name: "Remove all 2 rows" }).click();
    await expect.poll(studio.read).not.toContain("people.map");
    expect(studio.read()).toContain("Total");
  });
});
