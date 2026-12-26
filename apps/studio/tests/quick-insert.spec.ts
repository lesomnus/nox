import type { Page } from "@playwright/test";
import { expect, test } from "./studio";

const screen = (body: string) => `import {
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
  Text,
} from "@lesomnus/nox";

export default function Screen() {
  return (
    <Stack gap={16}>
      <Text>Above</Text>
      ${body}
    </Stack>
  );
}
`;
const find = async (page: Page, query: string) => {
  await page.keyboard.press("/");
  await page.getByRole("combobox", { name: "Find a component" }).fill(query);
};
const first = (page: Page) => page.getByRole("option").first();
const dialog = (page: Page, name: string) =>
  page.getByRole("dialog", { name, exact: true });

test.describe("with an empty table", () => {
  const source = screen('<Table aria-label="Records" />');
  test.use({ source });

  test("the selected container gets the part", async ({ studio, page }) => {
    await studio.selectLayer(2);
    await expect(studio.button("Insert into Table")).toBeVisible();
    await find(page, "table header");
    await expect(dialog(page, "Insert into Table")).toBeVisible();
    await expect(first(page)).not.toHaveAttribute("aria-disabled");
    await page.keyboard.press("Enter");
    const header = source.replace(
      '<Table aria-label="Records" />',
      '<Table aria-label="Records">\n        <TableHeader />\n      </Table>',
    );
    await studio.saved(header);
    await expect(studio.layers().nth(3)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await find(page, "table row");
    await expect(dialog(page, "Insert into TableHeader")).toBeVisible();
    await page.keyboard.press("Enter");
    await studio.saved(
      header.replace(
        "<TableHeader />",
        "<TableHeader>\n          <TableRow />\n        </TableHeader>",
      ),
    );
  });

  test("a match that does not fit says why and nothing else goes in", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(1);
    await find(page, "table row");
    await expect(dialog(page, "Insert into Stack")).toBeVisible();
    await expect(first(page)).toHaveAttribute("aria-label", "Table row");
    await expect(first(page)).toHaveAttribute("aria-disabled", "true");
    await expect(first(page)).toContainText("belongs directly inside");
    await page.keyboard.press("Enter");
    await expect(dialog(page, "Insert into Stack")).toBeVisible();
    await expect(page.locator(".quick-hint")).toContainText(
      "belongs directly inside",
    );
    expect(studio.read()).toBe(source);
  });

  test("something for a container further out tells where it goes", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(2);
    await find(page, "button");
    await expect(dialog(page, "Insert into Table")).toBeVisible();
    await expect(first(page)).toHaveAttribute("aria-label", "Button");
    await expect(first(page)).toContainText("into Stack");
    await page.keyboard.press("Enter");
    await studio.saved(
      source
        .replace(
          '<Table aria-label="Records" />',
          '<Table aria-label="Records" />\n      <Button type="button">Button</Button>',
        )
        .replace("  Text,\n", "  Text,\n  Button,\n"),
    );
  });

  test("the whole name comes first", async ({ studio, page }) => {
    await studio.selectLayer(0);
    await find(page, "table");
    await expect(first(page)).toHaveAttribute("aria-label", "Table");
    await page.keyboard.press("Enter");
    // It starts with something to change instead of nothing to see.
    await expect(studio.screen().getByRole("row")).toHaveCount(4);
    await expect(studio.screen().getByRole("columnheader")).toHaveCount(3);
    await expect(
      page.locator('[role="treeitem"][aria-selected="true"]'),
    ).toContainText("Table");
    await page.keyboard.press("Control+z");
    await studio.saved(source);
  });
});

test.describe("elements of HTML", () => {
  const source = `export default function Page() {
  return (
    <main>
      <p>Hello</p>
      <table>
        <tbody>
          <tr>
            <td>One</td>
          </tr>
        </tbody>
      </table>
    </main>
  );
}
`;
  test.use({ source });

  test("go where HTML allows them", async ({ studio, page }) => {
    await studio.selectLayer(4);
    await find(page, "td");
    await expect(dialog(page, "Insert into tr")).toBeVisible();
    await page.keyboard.press("Enter");
    const cell = source.replace(
      "<td>One</td>",
      "<td>One</td>\n            <td>Value</td>",
    );
    await studio.saved(cell);
    await studio.selectLayer(0);
    await find(page, "li");
    await expect(first(page)).toHaveAttribute("aria-label", "<li>");
    await expect(first(page)).toContainText("directly inside ul or ol");
    await page.keyboard.press("Enter");
    expect(studio.read()).toBe(cell);
    await page
      .getByRole("combobox", { name: "Find a component" })
      .fill("numbered");
    await page.keyboard.press("Enter");
    await studio.saved(
      cell.replace(
        "      </table>\n",
        "      </table>\n      <ol>\n        <li>One</li>\n        <li>Two</li>\n        <li>Three</li>\n      </ol>\n",
      ),
    );
  });

  test("a line break goes into the text", async ({ studio, page }) => {
    await studio.selectLayer(1);
    await find(page, "br");
    await expect(first(page)).toContainText("into p");
    await page.keyboard.press("Enter");
    await studio.saved(
      source.replace(
        "<p>Hello</p>",
        "<p>\n        Hello\n        <br />\n      </p>",
      ),
    );
  });
});

test.describe("with a table that has all its parts", () => {
  const cells = (names: string[], tag: string) =>
    names.map((n) => `            <${tag}>${n}</${tag}>\n`).join("");
  const table = (head: string[], ...rows: string[][]) =>
    `<Table aria-label="Records">
        <TableHeader>
          <TableRow>
${cells(head, "TableHead")}          </TableRow>
        </TableHeader>
        <TableBody>
${rows.map((r) => `          <TableRow>\n${cells(r, "TableCell")}          </TableRow>\n`).join("")}        </TableBody>
      </Table>`;
  const page_ = (body: string) =>
    screen(body).replace("  TableHeader,\n", "  TableHead,\n  TableHeader,\n");
  const source = page_(
    table(["Name", "City"], ["Ada", "Paris"], ["Bo", "Rome"]),
  );
  test.use({ source });

  test("it takes no second header, and a row goes to the body", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(2);
    await find(page, "table header");
    await expect(first(page)).toHaveAttribute("aria-label", "Table header");
    await expect(first(page)).toContainText("has a header already");
    await page.keyboard.press("Enter");
    await expect(page.locator(".quick-hint")).toContainText("has a header");
    await page
      .getByRole("combobox", { name: "Find a component" })
      .fill("table row");
    await expect(first(page)).toContainText("into TableBody");
    await page.keyboard.press("Enter");
    await studio.saved(
      page_(
        table(
          ["Name", "City"],
          ["Ada", "Paris"],
          ["Bo", "Rome"],
          ["Value", "Value"],
        ),
      ),
    );
  });

  test("a cell is a column", async ({ studio, page }) => {
    await studio.layers().filter({ hasText: "Ada" }).click();
    await find(page, "table cell");
    await expect(first(page)).toContainText("adds a column");
    await page.keyboard.press("Enter");
    await studio.saved(
      page_(
        table(
          ["Name", "Column 3", "City"],
          ["Ada", "Value", "Paris"],
          ["Bo", "Value", "Rome"],
        ),
      ),
    );
    await page.keyboard.press("Control+z");
    await studio.saved(source);
  });

  test("a header goes before the rows", async ({ studio, page }) => {
    await studio
      .layers()
      .filter({ hasText: /^\s*TableHeader/ })
      .click();
    await page.keyboard.press("Delete");
    await expect.poll(studio.read).not.toContain("<TableHeader>");
    await studio.selectLayer(2);
    await find(page, "table header");
    await page.keyboard.press("Enter");
    await expect
      .poll(studio.read)
      .toContain(
        table(["Column 1", "Column 2"], ["Ada", "Paris"], ["Bo", "Rome"]),
      );
  });
});

test.describe("inside of a control", () => {
  test.use({
    source: `export default function Page() {
  return (
    <main>
      <button type="button">
        <span>Go</span>
      </button>
    </main>
  );
}
`,
  });
  test("there is no place for other controls", async ({ studio, page }) => {
    await studio.selectLayer(1);
    for (const name of ["Text field", "Form", "Dialog"]) {
      await find(page, name);
      await expect(first(page)).toHaveAttribute("aria-label", name);
      await expect(first(page)).toContainText("into main");
      await page.keyboard.press("Escape");
    }
    // The element, and not the component of the same name.
    await find(page, "<button>");
    await expect(first(page)).toHaveAttribute("aria-label", "<button>");
  });
});

test.describe("a setting row", () => {
  const source = screen("<Text>Below</Text>");
  test.use({ source });
  test("has one label for what is seen and what is read out", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(2);
    await find(page, "setting");
    await expect(first(page)).toHaveAttribute("aria-label", "Setting row");
    await page.keyboard.press("Enter");
    await expect
      .poll(studio.read)
      .toContain(
        '<Switch label="Setting" checked={false} onChange={() => {}} />',
      );
    await studio.selectLayer(4);
    const text = page.getByRole("textbox", { name: "Text", exact: true });
    await text.fill("Dark mode");
    await text.press("Enter");
    await expect.poll(studio.read).toContain('<Switch label="Dark mode"');
    expect(studio.read()).toContain("<Text>Dark mode</Text>");
    await page.keyboard.press("Control+z");
    await expect.poll(studio.read).toContain('<Switch label="Setting"');
    expect(studio.read()).toContain("<Text>Setting</Text>");
  });
});
