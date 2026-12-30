import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { alpha, board, line } from "./board";
import { expect, test } from "./studio";

test.use({
  source: board(),
  permissions: ["clipboard-read", "clipboard-write"],
});
const clipboard = (page: import("@playwright/test").Page) =>
  page.evaluate(() => navigator.clipboard.readText());

test("copy puts TSX on the clipboard and paste follows the selection", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(2);
  await page.keyboard.press("Control+c");
  expect(await clipboard(page)).toBe('<Text size="sm">Alpha</Text>');
  await page.keyboard.press("Control+v");
  await studio.saved(board(alpha + alpha + line("Beta") + line("Gamma")));
  await expect(studio.layers().nth(3)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+z");
  await studio.saved(board());

  // A selected container takes the copy at its end.
  await studio.selectLayer(5);
  await page.keyboard.press("Control+v");
  await studio.saved(board(undefined, line("Delta") + alpha));
  await page.keyboard.press("Control+z");
  await studio.saved(board());

  // A container with its own copy gets it as a neighbor.
  await studio.selectLayer(5);
  await page.keyboard.press("Control+c");
  expect(await clipboard(page)).toBe(
    "<Box padding={16}>\n  <Text>Delta</Text>\n</Box>",
  );
  await page.keyboard.press("Control+v");
  const box = "      <Box padding={16}>\n" + line("Delta") + "      </Box>\n";
  await studio.saved(board().replace(box, box + box));
});

test("cut moves several layers to another container", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(2);
  await studio
    .layers()
    .nth(3)
    .click({ modifiers: ["Shift"] });
  await page.keyboard.press("Control+x");
  await studio.saved(board(line("Gamma")));
  await studio.selectLayer(3);
  await page.keyboard.press("Control+v");
  await studio.saved(
    board(line("Gamma"), line("Delta") + alpha + line("Beta")),
  );
  await expect(
    page.locator('[role="treeitem"][aria-selected="true"]'),
  ).toHaveCount(2);
});

test("a snippet from another screen brings its imports", async ({
  studio,
  page,
}) => {
  const paste = async (text: string) => {
    await page.evaluate((t) => navigator.clipboard.writeText(t), text);
    await page.locator(".viewport").focus();
    await page.keyboard.press("Control+v");
  };
  await studio.selectLayer(6);
  await paste('<Button variant="solid">Go</Button>');
  await studio.saved(
    board(
      undefined,
      line("Delta") + '        <Button variant="solid">Go</Button>\n',
      "Box, Stack, Text, Button",
    ),
  );
  await page.keyboard.press("Control+z");
  await studio.saved(board());

  // Plain text becomes a Text, with characters that JSX would read as code.
  await studio.selectLayer(6);
  await paste("a < b\n{c}");
  await studio.saved(board(undefined, line("Delta") + line('{"a < b {c}"}')));
  await page.keyboard.press("Control+z");
  await studio.saved(board());

  for (const [text, reason] of [
    ["<script>x</script>", "script is neither a component of Nox"],
    // What the real app would load, whatever has it.
    [
      '<Text style={{ background: "url(https://x.example/a.png)" }}>A</Text>',
      "Text style background loads a file from an address",
    ],
    [
      '<Stack background="url(https://x.example/a.png)" />',
      "Stack background loads a file from an address",
    ],
    ['<img src="https://x.example/a.png">', "img src points to another site"],
    ['<p><b onclick="x()">A</b></p>', "b onclick is not a property"],
    ["<Text>{name}</Text>", "This is from outside Studio and uses its code"],
    ['<input id="q">', "input has no label around it"],
    ["<GridItem />", "GridItem"],
  ]) {
    await paste(text);
    // What the edit server refuses stays until somebody has read it.
    await expect(
      page.locator("p[role=status], .error-notice").filter({ hasText: reason }),
    ).toBeVisible();
  }
  expect(studio.read()).toBe(board());
});

test("Alt+drag leaves the original and places a copy", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  const from = await studio.center(studio.node(3));
  const delta = await studio.box(studio.node(6));
  await page.mouse.move(from.x, from.y);
  await page.keyboard.down("Alt");
  await page.mouse.down();
  await page.mouse.move(delta.x + 5, delta.y + delta.height - 2, { steps: 8 });
  await expect(page.locator(".drop-target .name-tag")).toHaveText(
    "Copy Text → Box",
  );
  await expect(studio.node(1)).toHaveText("AlphaBetaGamma");
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await studio.saved(board(undefined, line("Delta") + line("Beta")));
  await expect(studio.layers().nth(7)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+z");
  await studio.saved(board());
});

test.describe("layers with code", () => {
  test.use({
    source: board()
      .replace("  return (", '  const name = "Lin";\n  return (')
      .replace(">Beta<", ">{name}<"),
  });
  test("are copied with it on the same screen and not cut", async ({
    studio,
    page,
  }) => {
    const before = studio.read();
    await studio.selectLayer(3);
    await page.keyboard.press("Control+x");
    await expect(page.locator("p[role=status]")).toContainText("uses code");
    expect(studio.read()).toBe(before);
    await page.keyboard.press("Control+c");
    await studio.selectLayer(5);
    await page.keyboard.press("Control+v");
    await studio.saved(
      before.replace(line("Delta"), line("Delta") + line("{name}")),
    );
  });
});

test.describe("a component that Studio inserted", () => {
  const switched =
    '        <Switch label="Mail" checked={false} onChange={() => {}} />\n';
  test.use({
    source: board(
      line("Beta") + switched,
      undefined,
      "Box, Stack, Switch, Text",
    ),
  });
  test("is cut and pasted into another screen with its empty handler", async ({
    studio,
    page,
  }) => {
    const other = resolve(dirname(studio.file), "second.tsx");
    writeFileSync(other, board());
    await studio.selectLayer(3);
    await page.keyboard.press("Control+x");
    // Nothing else uses the component, so its import goes as well.
    await studio.saved(board(line("Beta"), undefined, "Box, Stack, Text"));
    await page.keyboard.press("Control+o");
    const find = page.getByRole("combobox", { name: "Find a file" });
    await find.fill(other.slice(resolve(".").length + 1));
    await find.press("Enter");
    await expect(find).toHaveCount(0);
    await expect(studio.layers()).toHaveCount(7);
    await studio.selectLayer(5);
    await page.keyboard.press("Control+v");
    await expect
      .poll(() => readFileSync(other, "utf8"))
      .toBe(
        board(undefined, line("Delta") + switched, "Box, Stack, Text, Switch"),
      );
  });
});

test("an arrangement with a fixed style is cut and pasted into another screen", async ({
  studio,
  page,
}) => {
  const before = studio.read();
  await studio.selectLayer(0);
  await page.keyboard.press("/");
  const component = page.getByRole("combobox", { name: "Find a component" });
  await component.fill("Section columns");
  await component.press("Enter");
  await expect.poll(studio.read).toContain('style={{ alignContent: "start" }}');
  const inserted = studio.read();
  await studio.saved(inserted);
  await page.keyboard.press("Control+x");
  await studio.saved(before);
  const other = resolve(dirname(studio.file), "second.tsx");
  writeFileSync(other, before);
  await page.keyboard.press("Control+o");
  const find = page.getByRole("combobox", { name: "Find a file" });
  await find.fill(other.slice(resolve(".").length + 1));
  await find.press("Enter");
  await expect(find).toHaveCount(0);
  await expect(studio.layers()).toHaveCount(7);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+v");
  await expect.poll(() => readFileSync(other, "utf8")).toBe(inserted);
});

test.describe("a long screen", () => {
  const box = (n: number) =>
    `      <Box height={500} background="surface"><Text>${n}</Text></Box>\n`;
  test.use({
    source: `import { Box, Stack, Text } from "@lesomnus/nox";
export default function Long() {
  return (
    <Stack gap={8} width={320}>
${box(1)}${box(2)}${box(3)}    </Stack>
  );
}
`,
  });
  test("goes to a copy that is out of view, and undo selects the original", async ({
    studio,
    page,
  }) => {
    await page.locator(".viewport").focus();
    await page.keyboard.press("Control+0");
    const chosen = page.locator('[role="treeitem"][aria-selected="true"]');
    await studio.selectLayer(3);
    await page.keyboard.press("Control+d");
    await expect(studio.layers()).toHaveCount(9);
    const view = (await page.locator(".viewport").boundingBox())!;
    const copy = studio.screen().getByText("2", { exact: true }).nth(1);
    await expect
      .poll(async () => {
        const { y } = await studio.box(copy);
        return y > view.y && y < view.y + view.height;
      })
      .toBe(true);
    await page.keyboard.press("Control+z");
    await expect(studio.layers()).toHaveCount(7);
    await expect(chosen).toHaveCount(1);
    await expect(studio.layers().nth(3)).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

test("Ctrl+A is about layers and never about the text of the interface", async ({
  studio,
  page,
}) => {
  const chosen = page.locator('[role="treeitem"][aria-selected="true"]');
  const text = () => page.evaluate(() => String(getSelection()));
  const { x, y } = (await page.locator(".viewport").boundingBox())!;
  await page.mouse.click(x + 12, y + 60);
  await expect(chosen).toHaveCount(0);
  await page.keyboard.press("Control+a");
  await expect(chosen).toHaveCount(1);
  await expect(studio.layers().first()).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(await text()).toBe("");
  // Next to a selected layer, it is the others around it.
  await studio.click(studio.node(3));
  await studio.selectLayer(3);
  await page.keyboard.press("Control+a");
  await expect(chosen).toHaveCount(3);
  await studio.selectLayer(2);
  await page.keyboard.press("Control+c");
  expect(await clipboard(page)).toBe('<Text size="sm">Alpha</Text>');

  // The browser can still select all of the page, for example from its menu.
  await page.evaluate(() => document.execCommand("selectAll"));
  expect(await text()).not.toContain("Undo");
  expect(await text()).not.toContain("Properties");
  await page.evaluate(() => getSelection()!.removeAllRanges());

  // Code is text. A press on a layer is about the layer again.
  await page.keyboard.press("c");
  const code = page.getByRole("region", { name: "Source code" });
  await code.focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+c");
  await expect.poll(() => clipboard(page)).toContain("export default function");
  await studio.selectLayer(3);
  expect(await text()).toBe("");
  await page.keyboard.press("Control+c");
  await expect.poll(() => clipboard(page)).toBe("<Text>Beta</Text>");
  await page.keyboard.press("Control+v");
  await studio.saved(
    board(alpha + line("Beta") + line("Beta") + line("Gamma")),
  );
});

const card = (label: string, more = "") => `
      <Box padding={8}>
        <Text>${label}</Text>${more}
      </Box>`;
const cards = (body: string, name = "") =>
  `import { Box, Stack, Text } from "@lesomnus/nox";
export default function Screen() {${name}
  return (
    <Stack gap={8} width={320}>${body}
    </Stack>
  );
}
`;
const indented = (text: string) => text.replaceAll("\n", "\n  ");

test.describe("a container pasted where one of its own children is selected", () => {
  test.use({ source: cards(card("First")) });
  test("goes next to that child", async ({ studio, page }) => {
    await studio.selectLayer(1);
    await page.keyboard.press("Control+c");
    await studio.selectLayer(2);
    await page.keyboard.press("Control+v");
    const nested = cards(card("First", indented(card("First"))));
    await studio.saved(nested);
    await expect(studio.layers().nth(3)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.locator(".error-notice")).toHaveCount(0);

    // The outermost element has no place next to it, and its copy goes inside in the same way.
    await studio.selectLayer(0);
    await page.keyboard.press("Control+c");
    await studio.selectLayer(1);
    await page.keyboard.press("Control+v");
    await expect(studio.layers()).toHaveCount(10);
    await expect(page.locator(".error-notice")).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await studio.saved(nested);
  });
});
test.describe("the same with code in it", () => {
  const name = `\n  const name = "Kim";`;
  test.use({ source: cards(card("{name}"), name) });
  test("keeps the code", async ({ studio, page }) => {
    await studio.selectLayer(1);
    await page.keyboard.press("Control+c");
    await studio.selectLayer(2);
    await page.keyboard.press("Control+v");
    await studio.saved(cards(card("{name}", indented(card("{name}"))), name));
    await page.keyboard.press("Control+z");
    await studio.saved(cards(card("{name}"), name));
  });
});

for (const [name, inner, reason] of [
  ["form", "<form>", "A form cannot be inside another form."],
  ["link", '<a href="#top">', "cannot be inside"],
])
  test.describe(`the outermost element with a ${name} in it`, () => {
    const source = `import { Stack, Text } from "@lesomnus/nox";

export default function Screen() {
  return (
    <Stack gap={8}>
      ${inner}
        <Text>Inside</Text>
      </${inner.slice(1).split(/[ >]/)[0]}>
      <Text>Outside</Text>
    </Stack>
  );
}
`;
    test.use({ source });
    test("is refused inside of that", async ({ studio, page }) => {
      await studio.selectLayer(0);
      await page.keyboard.press("Control+c");
      await studio.selectLayer(2);
      await page.keyboard.press("Control+v");
      await expect(page.locator(".studio-status")).toContainText(reason);
      expect(studio.read()).toBe(source);
      // Anywhere else it can.
      await studio.selectLayer(3);
      await page.keyboard.press("Control+v");
      await expect(studio.layers()).toHaveCount(8);
    });
  });
