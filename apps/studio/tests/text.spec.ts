import { expect, test } from "./studio";

const source = `import { Button, Stack, Text } from "@lesomnus/nox";
export default function Screen() {
  const name = "Lin";
  return (
    <Stack padding={20} gap={12} width={360}>
      <Button type="button" variant="solid">
        Save changes
      </Button>
      <Text>
        A longer text that Prettier wraps, because it does not fit into the
        width of a line.
      </Text>
      <Text>Fish &amp; chips</Text>
      <Text>
        Hello {name}, welcome <strong>back</strong> again
      </Text>
      <Text>{name}</Text>
    </Stack>
  );
}
`;
test.use({ source });

test("wrapped text and text with entities are edited in place", async ({
  studio,
  page,
}) => {
  const editor = page.locator(".text-editor");
  const button = studio.node(1);
  await studio.click(button);
  await studio.click(button, { clickCount: 2 });
  await expect(editor).toHaveValue("Save changes");
  await editor.fill("Save now");
  await editor.press("Enter");
  let now = source.replace("Save changes", "Save now");
  await studio.saved(now);
  await expect(button).toHaveText("Save now");

  await studio.click(studio.node(3));
  await studio.click(studio.node(3), { clickCount: 2 });
  await expect(editor).toHaveValue("Fish & chips");
  await editor.fill("Fish & rice");
  await editor.press("Enter");
  now = now.replace("&amp; chips", "&amp; rice");
  await studio.saved(now);

  await studio.selectLayer(2);
  const content = page.getByRole("textbox", { name: "Text", exact: true });
  await expect(content).toHaveValue(
    "A longer text that Prettier wraps, because it does not fit into the width of a line.",
  );
  await content.fill("A longer text that Prettier wraps no more");
  await content.press("Enter");
  await expect
    .poll(studio.read)
    .toContain("<Text>A longer text that Prettier wraps no more</Text>");
});

test("text next to code is edited in parts", async ({ studio, page }) => {
  await studio.selectLayer(4);
  const parts = page.getByRole("group", { name: "Text parts" });
  await expect(parts.getByRole("textbox")).toHaveCount(3);
  await expect(
    parts.getByRole("button", { name: /Set in code.*\{name\}/ }),
  ).toBeVisible();
  const first = parts.getByRole("textbox", { name: "Text part 1" });
  await expect(first).toHaveValue("Hello");
  await first.fill("Hi");
  await first.press("Enter");
  // The space before the name stays.
  let now = source.replace("Hello {name}", "Hi {name}");
  await studio.saved(now);
  await expect(studio.node(4)).toHaveText("Hi Lin, welcome back again");

  // On the canvas, the part under the pointer is edited.
  const box = await studio.box(studio.node(4));
  await page.mouse.dblclick(box.x + 6, box.y + box.height / 2);
  const editor = page.locator(".text-editor");
  await expect(editor).toHaveValue("Hi");
  await editor.fill("Hey");
  await editor.press("Enter");
  now = now.replace("Hi {name}", "Hey {name}");
  await studio.saved(now);
});

test("Layers shows and finds text", async ({ studio, page }) => {
  await expect(studio.layers().nth(1)).toContainText("Save changes");
  await expect(studio.layers().nth(2)).toContainText("A longer text that");
  await expect(studio.layers().nth(3)).toContainText("Fish & chips");
  // The element in it is a layer of its own, so only its first text tells it.
  await expect(studio.layers().nth(4)).toContainText("Hello");
  await expect(studio.layers().nth(5)).toContainText("strongback");
  await page.getByRole("searchbox", { name: "Search layers" }).fill("chips");
  await expect(studio.layers()).toHaveCount(2);
});

test("T and what is typed are one step to undo", async ({ studio, page }) => {
  const before = studio.read();
  await studio.selectLayer(0);
  await page.keyboard.press("t");
  await expect(page.locator(".text-editor, [contenteditable]")).toHaveCount(1);
  await page.keyboard.type("Hello");
  await page.keyboard.press("Enter");
  await expect.poll(studio.read).toContain("<Text>Hello</Text>");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await studio.saved(before);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(studio.read).toContain("<Text>Hello</Text>");
  // A later change of the same text is a step of its own.
  const added = studio.read();
  const text = studio.screen().getByText("Hello", { exact: true });
  await studio.click(text, { modifiers: ["ControlOrMeta"] });
  await studio.click(text, { clickCount: 2 });
  await expect(page.locator(".text-editor")).toHaveValue("Hello");
  await page.locator(".text-editor").fill("Bye");
  await page.keyboard.press("Enter");
  await expect.poll(studio.read).toContain("<Text>Bye</Text>");
  await page.keyboard.press("Control+z");
  await studio.saved(added);
});
