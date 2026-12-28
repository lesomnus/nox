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
