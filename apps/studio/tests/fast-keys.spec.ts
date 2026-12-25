import { expect, test, type Studio } from "./studio";

const letters = ["A", "B", "C", "D", "E", "F"];
const row = (names = letters) => `import { Stack, Text } from "@lesomnus/nox";
export default function Row() {
  return (
    <Stack direction="row" gap={20} padding={20}>
${names.map((n) => `      <Text>${n}</Text>\n`).join("")}    </Stack>
  );
}
`;
test.use({ source: row() });
const order = (studio: Studio) =>
  [...studio.read().matchAll(/<Text>(.)</g)].map((m) => m[1]).join("");

test("every press of an arrow key counts, however fast", async ({
  studio,
  page,
}) => {
  await studio.click(studio.node(1), { modifiers: ["ControlOrMeta"] });
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await studio.saved(row(["B", "C", "D", "E", "F", "A"]));
  await expect(studio.layers().nth(6)).toHaveAttribute("aria-selected", "true");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
  await studio.saved(row(["B", "C", "A", "D", "E", "F"]));
  // Undo waits for the presses before it.
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Control+z");
  await expect(page.locator(".save-state")).toContainText("Saved to");
  await expect.poll(() => order(studio)).not.toBe("BCDEAF");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("so does every press of Alt and an arrow key in Layers", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  await studio.layers().nth(1).focus();
  await page.keyboard.down("Alt");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown");
  await studio.saved(row(["B", "C", "D", "E", "A", "F"]));
  // The focus is still on the layer.
  await expect(studio.layers().nth(5)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.up("Alt");
  await studio.saved(row(["B", "C", "D", "A", "E", "F"]));
});
