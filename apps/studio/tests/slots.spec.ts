import { expect, test } from "./studio";

const toolbar = (props: string, rest = "") => `import {
  Button,
  LinkButton,
  PageToolbar,
  Stack,
  Text,
} from "@lesomnus/nox";
export default function Page() {
  return (
    <Stack gap={16} padding={16} width={480}>
      <PageToolbar${props}>
        <Text>Title</Text>
      </PageToolbar>
      <Text>Below</Text>${rest}
    </Stack>
  );
}
`;
const save = ' actions={<Button type="button">Save</Button>}';
const source = toolbar(save);
test.use({ source });

test("elements in properties are layers, and empty slots can be filled", async ({
  studio,
  page,
}) => {
  const rows = studio.layers();
  await expect(rows).toHaveCount(5);
  const button = rows.filter({ hasText: "Save" });
  await expect(button.locator(".layer-prop")).toHaveText("actions");
  // It is a layer, so nothing says that code sets it.
  await expect(
    rows.filter({ hasText: "PageToolbar" }).locator(".layer-badge"),
  ).toHaveCount(0);

  await rows.filter({ hasText: "PageToolbar" }).click();
  const slots = page.getByRole("region", { name: "Slots" });
  await expect(
    slots.getByRole("button", { name: "Select Button in actions" }),
  ).toBeVisible();
  // In Layers, only the empty one has a place of its own.
  const empty = page.getByRole("button", { name: /^Insert into .* of Page/ });
  await expect(empty).toHaveCount(1);
  await empty.click();
  const find = page.getByRole("combobox", { name: "Find a component" });
  await find.fill("text");
  await find.press("Enter");
  await expect
    .poll(studio.read)
    .toContain(
      `      <PageToolbar\n        actions={<Button type="button">Save</Button>}\n        center={<Text>Text</Text>}\n      >`,
    );
  await expect(
    studio.screen().getByText("Text", { exact: true }),
  ).toBeVisible();
  const added = rows.filter({ has: page.getByText("center", { exact: true }) });
  await expect(added).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Delete");
  await studio.saved(source);
});

test("a component in a slot is replaced and removed from the inspector", async ({
  studio,
  page,
}) => {
  await studio.layers().filter({ hasText: "PageToolbar" }).click();
  await page.getByRole("button", { name: "Replace actions" }).click();
  const find = page.getByRole("combobox", { name: "Find a component" });
  await find.fill("divider");
  await find.press("Enter");
  // The import of what is gone goes as well, and the shorter list fits on a line.
  const now = (names: string, props: string) =>
    toolbar(props).replace(/^import \{[^}]*\}/, `import { ${names} }`);
  await studio.saved(
    now(
      "LinkButton, PageToolbar, Stack, Text, Divider",
      " actions={<Divider />}",
    ),
  );
  await studio.layers().filter({ hasText: "PageToolbar" }).click();
  await page.getByRole("button", { name: "Remove actions" }).click();
  await studio.saved(now("LinkButton, PageToolbar, Stack, Text", ""));
  await expect(
    page.getByRole("button", { name: "Insert into actions", exact: true }),
  ).toBeVisible();
});

test("rows move in and out of slots", async ({ studio, page }) => {
  const rows = studio.layers();
  const below = rows.filter({ hasText: "Below" });
  await rows.filter({ hasText: "Save" }).dragTo(below, {
    targetPosition: { x: 60, y: 24 },
  });
  const out = toolbar("", '\n      <Button type="button">Save</Button>');
  await studio.saved(out);

  await rows.filter({ hasText: "PageToolbar" }).click();
  const place = page.locator('.layer-empty[data-into="center"]');
  await rows.filter({ hasText: "Save" }).dragTo(place);
  // Taking hold of a row selects it, so its new place has to be there all along.
  await studio.saved(toolbar(save.replace("actions", "center")));
});

test.describe("a container in a property", () => {
  const holds = (
    actions: string,
  ) => `import { Button, PageToolbar, Stack, Text } from "@lesomnus/nox";

export default function Screen() {
  return (
    <Stack>
      <PageToolbar
        actions={
${actions.replace(/^/gm, "          ")}
        }
      >
        Title
      </PageToolbar>
    </Stack>
  );
}
`;
  const source = holds(`<Stack gap={8}>
  <Text>Saved</Text>
  <Button type="button">Send</Button>
</Stack>`);
  test.use({ source });
  test("is unwrapped into what the property can hold", async ({
    studio,
    page,
  }) => {
    await studio.layers().filter({ hasText: "Stack" }).nth(1).click();
    await page.keyboard.press("Control+Backspace");
    const loose = holds(`<>
  <Text>Saved</Text>
  <Button type="button">Send</Button>
</>`);
    await studio.saved(loose);
    await expect(
      page.locator('[role="treeitem"][aria-selected="true"]'),
    ).toHaveCount(2);
    // What is left is needed, and says so.
    await studio.layers().filter({ hasText: "Fragment" }).click();
    await page.keyboard.press("Control+Shift+G");
    await expect(page.getByRole("status")).toContainText("holds one element");
    expect(studio.read()).toBe(loose);
    await page.keyboard.press("Control+z");
    await studio.saved(source);
  });
});
