import { expect, profile, test } from "./studio";

const withButton = (at: "inner" | "root") => {
  const snippet = '<Button type="button">Button</Button>';
  return at === "inner"
    ? profile.replace("</Text></Stack>", `</Text>${snippet}</Stack>`)
    : profile.replace("  </Stack>;", `    ${snippet}\n  </Stack>;`);
};

test("a component dragged onto the canvas lands in the marked container", async ({
  studio,
  page,
}) => {
  await page.getByRole("tab", { name: "Components" }).click();
  await expect(studio.button("Insert LayerItem")).toBeDisabled();
  const item = await studio.center(studio.button("Insert Button"));
  const target = (await studio.node(1).boundingBox())!;
  await page.mouse.move(item.x, item.y);
  await page.mouse.down();
  await page.mouse.move(target.x + 200, target.y + 8, { steps: 8 });
  await page.mouse.move(target.x + 201, target.y + 8);
  await expect(page.locator(".drop-target .name-tag")).toHaveText(
    "Button → Stack",
  );
  const marked = (await page.locator(".drop-target").boundingBox())!;
  expect(marked.y).toBeCloseTo(target.y, 0);
  expect(studio.read()).toBe(profile);
  await page.mouse.up();
  await studio.saved(withButton("inner"));
  await expect(page.locator(".drop-target")).toHaveCount(0);
  // The new element is selected.
  await page.getByRole("tab", { name: "Layers" }).click();
  await expect(studio.layers().nth(3)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+z");
  await studio.saved(profile);
});

test("quick insert adds to the selected container", async ({
  studio,
  page,
}) => {
  // Text cannot contain components, so its parent receives the new one.
  await studio.selectLayer(3);
  await page.keyboard.press("/");
  await expect(
    page.getByRole("dialog", { name: "Insert into Stack" }),
  ).toBeVisible();
  await page.getByRole("combobox", { name: "Find a component" }).fill("action");
  await page.keyboard.press("Enter");
  await studio.saved(withButton("root"));
  await expect(studio.layers()).toHaveCount(6);
  await expect(studio.layers().last()).toHaveAttribute("aria-selected", "true");
});

test("an anchored item can be added to a Layer and offset by dragging", async ({
  studio,
  page,
}) => {
  const layered = `import { Layer, LayerItem, Text } from "@lesomnus/nox";
export default function Card(){return <Layer height={200}><LayerItem anchor="bottom-right" x={10} y={10}><Text>Badge</Text></LayerItem></Layer>}`;
  studio.write(layered);
  await expect(studio.layers()).toHaveCount(3);
  await studio.selectLayer(1);
  const badge = await studio.center(studio.node(1));
  await page.mouse.move(badge.x, badge.y);
  await page.mouse.down();
  await page.mouse.move(badge.x - 15, badge.y - 25, { steps: 5 });
  await expect(studio.node(1)).toHaveCSS("right", "25px");
  await page.mouse.up();
  await studio.saved(layered.replace("x={10} y={10}", "x={25} y={35}"));
  await page.keyboard.press("Control+z");
  await studio.saved(layered);
});
