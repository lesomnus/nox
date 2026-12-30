import { expect, test } from "./studio";

const members = `import {
  Avatar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableRow,
} from "@lesomnus/nox";

export default function Members() {
  return (
    <Stack padding={24}>
      <Table aria-label="Members">
        <TableBody>
          <TableRow>
            <TableCell>
              Atlas
              <Avatar name="Mina" />
            </TableCell>
            <TableCell>Lead</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Stack>
  );
}
`;
const swapped = members.replace(
  `              Atlas
              <Avatar name="Mina" />
`,
  `              <Avatar name="Mina" />
              Atlas
`,
);
test.use({ source: members });

test("arrow keys and brackets lead an element past a text", async ({
  studio,
  page,
}) => {
  await studio
    .layers()
    .filter({ hasText: /^Avatar/ })
    .click();
  await page.locator(".viewport").focus();
  await page.keyboard.press("ArrowLeft");
  await studio.saved(swapped);
  // There is nothing before it any more.
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await studio.saved(members);
  await page.keyboard.press("Control+BracketLeft");
  await studio.saved(swapped);
  await page.keyboard.press("Control+z");
  await studio.saved(members);
});

test("a drag leads an element past a text", async ({ studio, page }) => {
  await studio
    .layers()
    .filter({ hasText: /^Avatar/ })
    .click();
  const image = await studio.box(studio.screen().getByRole("img").first());
  const cell = await studio.box(studio.screen().getByRole("cell").first());
  const y = image.y + image.height / 2;
  await page.mouse.move(image.x + image.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(cell.x + 12, y, { steps: 8 });
  await expect
    .poll(async () => {
      const now = await studio.box(studio.screen().getByRole("img").first());
      return now.x;
    })
    .toBeLessThan(image.x);
  await page.mouse.up();
  await studio.saved(swapped);
});

test("an element that cannot change places says why", async ({
  studio,
  page,
}) => {
  await studio.writeOutside(members.replace("              Atlas\n", ""));
  await studio
    .layers()
    .filter({ hasText: /^Avatar/ })
    .click();
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+BracketLeft");
  await expect(page.getByRole("status").first()).toContainText(
    "Avatar is alone in TableCell",
  );
  await studio.writeOutside(
    members.replace(
      "              Atlas\n",
      '              {"Atlas".trim()}\n',
    ),
  );
  await studio
    .layers()
    .filter({ hasText: /^Avatar/ })
    .click();
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+BracketLeft");
  await expect(page.getByRole("status").first()).toContainText(
    "Code in TableCell is next to Avatar",
  );
});

test("a cell takes an avatar with a name", async ({ studio, page }) => {
  await studio.writeOutside(
    members.replace("Lead</TableCell>", "</TableCell>"),
  );
  await studio
    .layers()
    .filter({ hasText: /^TableCell/ })
    .last()
    .click();
  await page.locator(".viewport").focus();
  await page.keyboard.press("/");
  const find = page.getByRole("combobox", { name: "Find a component" });
  await find.fill("avatar and name");
  await find.press("Enter");
  await expect
    .poll(studio.read)
    .toMatch(
      /<Stack direction="row" align="center" gap="sm">\s*<Avatar name="Mina" \/>\s*<Text>Mina<\/Text>/,
    );
});

const said = (text: string) => `export default function Note() {
  return (
    <main style={{ padding: 40 }}>
      ${text}
    </main>
  );
}
`;
for (const tag of ["p", "h2", "span", "strong", "li", "label", "td"])
  test.describe(`a link in the text of a ${tag}`, () => {
    const [open, close] =
      tag === "td"
        ? ["<table><tbody><tr>", "</tr></tbody></table>"]
        : tag === "li"
          ? ["<ul>", "</ul>"]
          : ["", ""];
    const inside = (words: string) =>
      said(`${open}<${tag}>${words}</${tag}>${close}`);
    const link = '<a href="#x">link</a>';
    test.use({ source: inside(`One ${link} two.`) });
    test("moves among the texts by keys and never out of it by a drag", async ({
      studio,
      page,
    }) => {
      const row = studio.layers().filter({ hasText: /^a/ });
      await row.click();
      await page.locator(".viewport").focus();
      await page.keyboard.press("ArrowLeft");
      const words = () => studio.screen().getByRole("link").locator("xpath=..");
      await expect
        .poll(() => studio.read())
        .toMatch(/<a href="#x">\s*link\s*<\/a>[^<]*One[^<]*two\./);
      await page.keyboard.press("Control+z");
      await studio.saved(inside(`One ${link} two.`));

      const from = await studio.box(studio.screen().getByRole("link"));
      const line = await studio.box(words());
      const y = from.y + from.height / 2;
      await page.mouse.move(from.x + from.width / 2, y);
      await page.mouse.down();
      // A hand does not stay on the line.
      await page.mouse.move(line.x + 3, line.y + line.height + 3, { steps: 8 });
      await expect
        .poll(async () => {
          const now = await studio.box(studio.screen().getByRole("link"));
          return now.x;
        })
        .toBeLessThan(from.x);
      await page.mouse.up();
      await expect
        .poll(() => studio.read())
        .toMatch(
          new RegExp(
            `<${tag}>\\s*<a href="#x">\\s*link\\s*</a>[^<]*One[^<]*two\\.\\s*</${tag}>`,
          ),
        );
    });
  });

test("arrow keys follow the row of a table, and another one says which do", async ({
  studio,
  page,
}) => {
  await studio.layers().filter({ hasText: "Lead" }).click();
  await page.locator(".viewport").focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator(".studio-status p[role=status]")).toContainText(
    "side by side. Press ← or →",
  );
  expect(studio.read()).toBe(members);
  await page.keyboard.press("ArrowLeft");
  await expect
    .poll(() => studio.read())
    .toMatch(/<TableCell>Lead<\/TableCell>\s*<TableCell>\s*Atlas/);
});

test.describe("words of several paragraphs", () => {
  const second = "<p>Alpha <i>it</i> <b>bold</b> gamma</p>";
  const link = '<a href="#x">link</a>';
  const source = said(
    `<p>One ${link} two.</p>\n      ${second}\n      <p>Plain words</p>`,
  );
  test.use({ source });
  const flat = (text: string) =>
    text
      .replaceAll('{" "}', " ")
      .replace(/\s+/g, " ")
      .replace(/> | </g, (at) => at.trim());

  test("the last of two elements goes past the end of the text", async ({
    studio,
    page,
  }) => {
    await studio.layers().filter({ hasText: /^b/ }).click();
    await page.locator(".viewport").focus();
    const next = source.replace(
      "<b>bold</b> gamma</p>",
      "gamma <b>bold</b></p>",
    );
    await page.keyboard.press("ArrowRight");
    await studio.saved(next);
    // Nothing is after it any more.
    await page.keyboard.press("ArrowRight");
    await expect(page.locator(".studio-status")).toContainText(
      "already the last",
    );
    await page.keyboard.press("Control+z");
    await studio.saved(source);
  });

  for (const [name, words, part, said, read] of [
    [
      "among the words",
      "Alpha",
      0.02,
      `<p>${link} Alpha <i>it</i>`,
      "link Alpha it bold gamma",
    ],
    [
      "at the end of the words",
      "Alpha",
      1,
      `gamma ${link}</p>`,
      "Alpha it bold gamma link",
    ],
    [
      "in front of plain words",
      "Plain",
      0.02,
      `<p>${link} Plain words</p>`,
      "link Plain words",
    ],
    [
      "after plain words",
      "Plain",
      1,
      `<p>Plain words ${link}</p>`,
      "Plain words link",
    ],
  ] as const)
    test(`a link is dragged into another paragraph, ${name}`, async ({
      studio,
      page,
    }) => {
      await studio.layers().filter({ hasText: /^a/ }).click();
      const screen = studio.screen();
      const from = await studio.box(screen.getByRole("link"));
      const line = await studio.box(screen.getByText(words).last());
      // The paragraph is wider than its words.
      const x = part === 1 ? line.width - 20 : line.width * part;
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      // Between boxes, their edges mean next to them. A sentence has no such edge.
      await page.mouse.move(line.x + x, line.y + 3, { steps: 8 });
      await expect(page.locator(".drop-target .name-tag")).toHaveText("a → p");
      await page.mouse.up();
      await expect.poll(() => flat(studio.read())).toContain(flat(said));
      expect(flat(studio.read())).toMatch(/<p>One two\.<\/p>/);
      // The link does not touch a word.
      await expect
        .poll(() => screen.getByRole("link").locator("xpath=..").textContent())
        .toBe(read);
    });
});

test.describe("a text becomes a link", () => {
  const source = said("<p>See the docs now</p>");
  test.use({ source });
  const flat = (text: string) =>
    text
      .replaceAll('{" "}', " ")
      .replace(/\s+/g, " ")
      .replace(/(<p>) | (?=<\/p>)/g, "$1");

  test("as a whole, in one step", async ({ studio, page }) => {
    await studio.layers().filter({ hasText: "See the" }).click({
      button: "right",
    });
    await page.getByRole("menuitem", { name: "Make it a link" }).click();
    await expect
      .poll(() => flat(studio.read()))
      .toContain('<p><a href="#">See the docs now</a></p>');
    await expect(studio.layers().filter({ hasText: /^a/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.keyboard.press("Control+z");
    await studio.saved(source);
  });

  test.describe("that code gives", () => {
    const source = said(
      "<p>{who.name}</p>\n      <p>Hi {who.name}!</p>",
    ).replace("  return", '  const who = { name: "Lin" };\n  return');
    test.use({ source });
    test("with the code in it", async ({ studio, page }) => {
      for (const [index, words] of ["{who.name}", "Hi {who.name}!"].entries()) {
        await studio.layers().filter({ hasText: /^p/ }).nth(index).click({
          button: "right",
        });
        await page.getByRole("menuitem", { name: "Make it a link" }).click();
        await expect
          .poll(() => flat(studio.read()))
          .toContain(`<p><a href="#">${words}</a></p>`);
        await studio.button("Undo").click();
        await studio.saved(source);
      }
    });
  });

  test("in the part that is selected, with what was typed before", async ({
    studio,
    page,
  }) => {
    await studio.layers().filter({ hasText: "See the" }).click();
    await page.locator(".viewport").focus();
    await page.keyboard.press("Enter");
    const editor = page.locator("textarea.text-editor");
    await editor.fill("Read the docs now");
    await editor.evaluate((e: HTMLTextAreaElement) =>
      e.setSelectionRange(9, 13),
    );
    await studio.button("Make it a link").click();
    await expect
      .poll(() => flat(studio.read()))
      .toContain('<p>Read the <a href="#">docs</a> now</p>');
    await expect(editor).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await studio.saved(source);
  });
});
