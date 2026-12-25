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

test("a form field stands out from the page in the dark theme", async ({
  studio,
  page,
}) => {
  const input = page
    .locator('.art[data-active="true"] iframe')
    .contentFrame()
    .locator("input");
  await expect(input).toHaveValue("Nox");
  const canvas = await input.evaluate((node) => {
    const probe = node.ownerDocument.createElement("div");
    probe.style.background = "var(--ui-shade-16)";
    node.ownerDocument.body.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return Number(color.match(/[\d.]+/)![0]);
  });
  // On `canvas`, the default page of a screen, 17 of 16 could not be seen.
  expect((await shade(input)) - canvas).toBeGreaterThan(10);

  // The fields of Properties use the same color, on the panel.
  await studio.selectLayer(2);
  const label = page.getByRole("textbox", { name: "label", exact: true });
  await expect(label).toHaveValue("Name");
  expect((await shade(label)) - canvas).toBeGreaterThan(10);
});
