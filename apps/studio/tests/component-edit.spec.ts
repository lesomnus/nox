import { expect, test } from "./studio";

const source = `import { Button, Stack, Text } from "@lesomnus/nox";
import type { ReactNode } from "react";
import { Price } from "./price";
function Card({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Stack gap={4} padding={16} background="#232427">
      <Text weight="bold">{title}</Text>
      <Text>Member</Text>
      {children}
    </Stack>
  );
}
function Once() {
  return <Text id="note">Only here</Text>;
}
export default function Screen() {
  return (
    <Stack padding={20} gap={12} width={360}>
      <Card title="First">
        <Button type="button">Invite</Button>
      </Card>
      <Card title="Second" />
      <Once />
      <Price amount={12} />
    </Stack>
  );
}
`;
const price = `import { Stack, Text } from "@lesomnus/nox";
export function Price({ amount }: { amount: number }) {
  return (
    <Stack direction="row" gap={4}>
      <Text>Price</Text>
      <Text>{amount}</Text>
    </Stack>
  );
}
`;
test.use({ source, files: { "price.tsx": price } });

test("an instance is one unit on a screen", async ({ studio, page }) => {
  // The screen comes first, and nothing of the components has a row.
  await expect(studio.layers()).toHaveCount(6);
  await expect(studio.layers().first()).toHaveAttribute("aria-level", "1");
  await expect(studio.layers().filter({ hasText: "Member" })).toHaveCount(0);
  const chosen = page.locator('[role="treeitem"][aria-selected="true"]');
  for (const [text, name] of [
    ["Member", "Card"],
    ["Only here", "Once"],
    ["Price", "Price"],
  ]) {
    const inside = studio.screen().getByText(text, { exact: true }).first();
    // Neither a click, a double click nor one with Ctrl gets inside.
    await studio.click(inside);
    await expect(chosen).toContainText(name);
    await studio.click(inside, { clickCount: 2 });
    await expect(chosen).toContainText(name);
    // The text of a property can be typed right there, and no other one.
    const editor = page.locator(".text-editor");
    if (name === "Card") {
      await expect(editor).toHaveValue("First");
      await editor.press("Escape");
    }
    await expect(editor).toHaveCount(0);
    await studio.click(inside, { modifiers: ["ControlOrMeta"] });
    await expect(chosen).toContainText(name);
    await expect(chosen).toHaveCount(1);
  }
  expect(studio.read()).toBe(source);
});

test("what the screen passes in stays its own", async ({ studio, page }) => {
  const invite = studio.screen().getByText("Invite");
  await studio.click(invite, { modifiers: ["ControlOrMeta"] });
  await studio.click(invite, { clickCount: 2 });
  await page.locator(".text-editor").fill("Ask");
  await page.keyboard.press("Enter");
  let now = source.replace("Invite", "Ask");
  await studio.saved(now);
  await studio.click(studio.screen().getByText("Second"));
  await page.getByRole("textbox", { name: "title" }).fill("Last");
  await page.keyboard.press("Enter");
  now = now.replace("Second", "Last");
  await studio.saved(now);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Delete");
  await studio.saved(now.replace('      <Card title="Last" />\n', ""));
});
