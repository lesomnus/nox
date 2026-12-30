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
    const row = page.getByRole("option", { name: "Table row", exact: true });
    // Right below the first one that can go in.
    await expect(page.getByRole("option").nth(1)).toHaveAttribute(
      "aria-label",
      "Table row",
    );
    await expect(row).toHaveAttribute("aria-disabled", "true");
    await expect(row).toContainText("belongs directly inside");
    // It is there to be asked, although nothing can be done with it.
    await row.click({ force: true });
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
    await find(page, "<li>");
    const item = page.getByRole("option", { name: "<li>", exact: true });
    await expect(item).toHaveAttribute("aria-disabled", "true");
    await expect(item).toContainText("directly inside ul or ol");
    await item.click({ force: true });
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

  test("what cannot go in is never what Enter takes", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(0);
    await find(page, "row");
    await expect(first(page)).not.toHaveAttribute("aria-disabled");
    await expect(first(page)).toHaveAttribute("aria-selected", "true");
    // Its reason can still be read.
    await expect(
      page.getByRole("option", { name: "<tr>", exact: true }),
    ).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(studio.read).not.toBe(source);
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
    const header = page.getByRole("option", {
      name: "Table header",
      exact: true,
    });
    await expect(header).toContainText("has a header already");
    await header.click({ force: true });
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

test("a checkbox and a menu come with a label to see", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  for (const name of ["Checkbox field", "Menu field"]) {
    await find(page, name);
    await expect(first(page)).toHaveAttribute("aria-label", name);
    await page.keyboard.press("Enter");
    await expect(
      studio.screen().getByText("Option", { exact: true }),
    ).toHaveCount(name === "Menu field" ? 2 : 1);
    await studio.selectLayer(0);
  }
  await expect(studio.screen().getByRole("checkbox")).toBeVisible();
  await expect.poll(studio.read).toContain("choose={() => {}}");
});

test.describe("a setting row", () => {
  const source = screen("<Text>Below</Text>");
  test.use({ source });
  test("has one label for what is seen and what is read out", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(2);
    await find(page, "setting row");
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
    expect(studio.read()).toMatch(/<Text [^>]*>\s*Dark mode\s*<\/Text>/);
    await page.keyboard.press("Control+z");
    await expect.poll(studio.read).toContain('<Switch label="Setting"');
    expect(studio.read()).toMatch(/<Text [^>]*>\s*Setting\s*<\/Text>/);
  });
});

test.describe("beside a form", () => {
  const source = `import { Form, FormField, Stack } from "@lesomnus/nox";

export default function Screen() {
  return (
    <Stack gap={16}>
      <Form>
        <FormField label="Name">
          <input name="name" />
        </FormField>
      </Form>
    </Stack>
  );
}
`;
  test.use({ source });
  test("what has a form in it goes next to the form", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(1);
    for (const query of ["comment composer", "discussion"]) {
      await find(page, query);
      await expect(first(page)).not.toHaveAttribute("aria-disabled");
      await expect(first(page)).toContainText("into Stack");
      await page.keyboard.press("Escape");
    }
    await find(page, "discussion");
    await page.keyboard.press("Enter");
    await expect.poll(studio.read).toContain("</Form>\n      <Stack>");
    expect(studio.read()).toContain("        <CommentComposer");
    await expect(page.locator(".error-notice")).toHaveCount(0);
  });
});
test.describe("in a screen that is a form", () => {
  test.use({
    source: `import { Form, Text } from "@lesomnus/nox";

export default function Screen() {
  return (
    <Form>
      <Text>Name</Text>
    </Form>
  );
}
`,
  });
  test("the list says why there is no place for it", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(0);
    await find(page, "discussion");
    const option = page.getByRole("option", { name: "Discussion" });
    await expect(option).toHaveAttribute("aria-disabled", "true");
    await expect(option).toContainText(
      "CommentComposer is a form, and a form cannot be inside another form.",
    );
  });
});

test.describe("a form made from the keyboard", () => {
  test.use({ source: screen("") });
  const parents = (page: Page) =>
    page.getByRole("treeitem").evaluateAll((rows) => {
      const path: string[] = [];
      return rows.map((row) => {
        const depth = Number(row.getAttribute("aria-level")) - 1;
        path.length = depth;
        const [name] = (row as unknown as { innerText: string }).innerText
          .trim()
          .split(/\s/);
        path.push(name);
        return path.join(">");
      });
    });
  const add = async (page: Page, query: string, count: number) => {
    await find(page, query);
    await expect(first(page)).not.toHaveAttribute("aria-disabled");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("treeitem")).toHaveCount(count);
  };

  test("has its fields next to each other", async ({ studio, page }) => {
    await studio.selectLayer(1);
    await add(page, "form", 3);
    await add(page, "text field", 5);
    await add(page, "setting row", 8);
    await add(page, "select", 9);
    await add(page, "text area", 11);
    await add(page, "button", 12);
    const form = "Stack>Form";
    expect(await parents(page)).toEqual([
      "Stack",
      "Stack>Text",
      form,
      `${form}>FormField`,
      `${form}>FormField>input`,
      `${form}>Stack`,
      `${form}>Stack>Text`,
      `${form}>Stack>Switch`,
      `${form}>ValueMenu`,
      `${form}>FormField`,
      `${form}>FormField>textarea`,
      `${form}>Button`,
    ]);
    const menu = studio.screen().getByRole("combobox", { name: "Option" });
    expect((await studio.box(menu)).width).toBeGreaterThan(40);
  });

  test("offers an input first where a field has none", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(1);
    await add(page, "form", 3);
    await add(page, "text field", 5);
    await studio.selectLayer(4);
    await page.keyboard.press("Delete");
    await expect(studio.layers()).toHaveCount(4);
    await studio.selectLayer(3);
    await page.keyboard.press("/");
    await expect(dialog(page, "Insert into FormField")).toBeVisible();
    await expect(first(page)).toHaveAttribute("aria-label", "<input>");
    await page.keyboard.press("Enter");
    await expect(studio.layers()).toHaveCount(5);
    expect((await parents(page)).at(-1)).toBe("Stack>Form>FormField>input");
  });
});
