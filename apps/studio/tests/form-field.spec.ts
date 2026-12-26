import type { Locator } from "@playwright/test";
import { expect, test } from "./studio";

test.use({
  source: `import { Form, FormField, Stack } from "@lesomnus/nox";

export default function Fields() {
  return (
    <Stack gap={16} padding={24}>
      <Form>
        <FormField label="Name">
          <input defaultValue="Nox" />
        </FormField>
      </Form>
    </Stack>
  );
}
`,
});

/** How light the background of an element is, from 0 to 255. */
const shade = (target: Locator) =>
  target.evaluate((node) => {
    const [r, g, b] = getComputedStyle(node)
      .backgroundColor.match(/[\d.]+/g)!
      .map(Number);
    return (r + g + b) / 3;
  });

test("a field of Studio stands out from its panel in the dark theme", async ({
  studio,
  page,
}) => {
  const input = page
    .locator('.art[data-active="true"] iframe')
    .contentFrame()
    .locator("input");
  await expect(input).toHaveValue("Nox");
  const shadeOf = (name: string) =>
    input.evaluate((node, name) => {
      const probe = node.ownerDocument.createElement("div");
      probe.style.background = `var(${name})`;
      node.ownerDocument.body.append(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return Number(color.match(/[\d.]+/)![0]);
    }, name);
  // The screen keeps the color that Nox gives a form control.
  expect(await shade(input)).toBe(await shadeOf("--ui-shade-17"));

  // Studio lightens its own fields, which 17 on a panel of 16 would hide.
  await studio.selectLayer(2);
  const label = page.getByRole("textbox", { name: "label", exact: true });
  await expect(label).toHaveValue("Name");
  expect(
    (await shade(label)) - (await shadeOf("--ui-shade-16")),
  ).toBeGreaterThan(10);
});
