import { expect, test } from "./studio";

const source = `import { Button, Stack, Text } from "@lesomnus/nox";
const people = ["Ada", "Ben", "Cleo"];
function Card({ title }: { title: string }) {
  return (
    <Stack gap={4} padding={8} background="#232427">
      <Text weight="bold">{title}</Text>
      <Text>Member</Text>
    </Stack>
  );
}
export default function Screen() {
  const open = people.length > 2;
  return (
    <Stack padding={20} gap={12} width={360}>
      <Card title="First" />
      <Card title="Second" />
      {people.map((name) => (
        <Stack key={name} direction="row" gap={8}>
          <Text>{name}</Text>
          <Button type="button">Invite</Button>
        </Stack>
      ))}
      {open && <Text>More than two</Text>}
      {open ? <Text>Open</Text> : <Text>Closed</Text>}
    </Stack>
  );
}
`;
test.use({ source });

const dialog = (page: import("@playwright/test").Page) =>
  page.getByRole("dialog", { name: /This affects/ });
async function agree(
  page: import("@playwright/test").Page,
  name: string | RegExp,
) {
  await dialog(page).getByRole("button", { name }).click();
  // Nothing else has the focus before it is gone.
  await expect(page.locator(".shared-dialog")).toBeHidden();
}

test("an edit of a repeated row asks once and changes every row", async ({
  studio,
  page,
}) => {
  const rows = studio.layers().filter({ hasText: "Stack" });
  await rows.nth(2).click();
  const badge = page.getByRole("region", { name: "Shared layer" });
  await expect(badge).toContainText("Repeated ×3");
  await expect(badge).toContainText("Repeated by .map (line 17)");
  // Nothing can be changed by accident.
  await expect(studio.field("gap")).toHaveCount(0);
  await page.getByRole("button", { name: /^Gap is shared/ }).click();
  await expect(dialog(page)).toContainText("This affects all 3 rows");
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(studio.field("gap")).toHaveCount(0);
  await badge.getByRole("button", { name: "Edit all rows" }).click();
  await agree(page, "Change all 3 rows");
  await studio.field("gap").fill("16");
  await studio.field("gap").press("Enter");
  let now = source.replace(
    'direction="row" gap={8}',
    'direction="row" gap={16}',
  );
  await studio.saved(now);

  // The next edit does not ask. A click on any of the rows means all of them.
  const invite = studio.screen().getByText("Invite").nth(1);
  await studio.click(invite, { modifiers: ["ControlOrMeta"] });
  await studio.click(invite, { clickCount: 2 });
  const editor = page.locator(".text-editor");
  await editor.fill("Ask");
  await editor.press("Enter");
  now = now.replace("Invite", "Ask");
  await studio.saved(now);
  await expect(studio.screen().getByText("Ask", { exact: true })).toHaveCount(
    3,
  );
});

test("deleting a row says that it deletes the list", async ({
  studio,
  page,
}) => {
  await studio.layers().filter({ hasText: "Stack" }).nth(2).click();
  await page.keyboard.press("Delete");
  const asks = page.getByRole("dialog", { name: "This removes all 3 rows" });
  await expect(asks).toContainText("the whole list goes away with it");
  await asks.getByRole("button", { name: "Remove all 3 rows" }).click();
  await expect(page.locator(".shared-dialog")).toBeHidden();
  const start = source.indexOf("      {people.map");
  const end = source.indexOf("      {open &&");
  const left = source.slice(0, start) + source.slice(end);
  await studio.saved(left.replace("{ Button, ", "{ "));
  await page.keyboard.press("Control+z");
  await studio.saved(source);
});

test("a component that is used twice is edited in its definition", async ({
  studio,
  page,
}) => {
  const card = studio.screen().getByText("First");
  // The canvas knows which use was clicked, though nothing of it is in the page.
  await studio.click(card);
  const row = studio.layers().filter({ hasText: "Card" }).first();
  await expect(row).toHaveAttribute("aria-selected", "true");
  const badge = page.getByRole("region", { name: "Shared layer" });
  await expect(badge).toContainText("Component used ×2");
  // The properties are those of this use.
  const title = page.getByRole("textbox", { name: "title" });
  await expect(title).toHaveValue("First");
  await title.fill("One");
  await title.press("Enter");
  let now = source.replace('title="First"', 'title="One"');
  await studio.saved(now);

  await badge.getByRole("button", { name: "Go to definition" }).click();
  await expect(studio.layers().first()).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    page.getByRole("region", { name: "Bottom panel" }),
  ).toBeVisible();
  await expect(badge).toContainText("Part of Card");
  await badge.getByRole("button", { name: "Edit all uses" }).click();
  await agree(page, "Change all 2 instances");
  await studio.field("gap").fill("6");
  await studio.field("gap").press("Enter");
  now = now.replace("gap={4}", "gap={6}");
  await studio.saved(now);
  // Within the definition, layers can be added, copied and deleted.
  await studio.layers().filter({ hasText: "Member" }).click();
  await page.keyboard.press("Control+d");
  now = now.replace(
    "      <Text>Member</Text>\n",
    "      <Text>Member</Text>\n      <Text>Member</Text>\n",
  );
  await studio.saved(now);
  await expect(studio.screen().getByText("Member")).toHaveCount(4);
});

test("a condition moves with its layer, and a branch can be deleted", async ({
  studio,
  page,
}) => {
  await studio.layers().filter({ hasText: "More than two" }).click();
  await page.keyboard.press("Control+BracketLeft");
  const line = "      {open && <Text>More than two</Text>}\n";
  const without = source.replace(line, "");
  await studio.saved(
    without.replace("      {people.map", line + "      {people.map"),
  );
  await page.keyboard.press("Control+z");
  await studio.saved(source);
  await studio.layers().filter({ hasText: "Closed" }).click();
  await page.keyboard.press("Delete");
  await studio.saved(
    source.replace(
      "{open ? <Text>Open</Text> : <Text>Closed</Text>}",
      "{open ? <Text>Open</Text> : null}",
    ),
  );
});
