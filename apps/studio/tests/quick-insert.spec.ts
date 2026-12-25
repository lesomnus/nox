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
