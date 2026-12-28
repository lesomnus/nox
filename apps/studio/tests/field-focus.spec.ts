import type { Locator, Page } from "@playwright/test";
import { expect, test, type Studio } from "./studio";

// Two windows need a while to load on a busy machine.
test.describe.configure({ timeout: 180_000 });

const source = `import { Box, Stack, Switch, Text } from "@lesomnus/nox";

export default function Board() {
  return (
    <Stack gap={20} padding={20} width={400}>
      <Stack gap={8} align="start">
        <Text>Alpha</Text>
        <Text>Beta</Text>
      </Stack>
      <Box padding={16} background="surface">
        <Text>Delta</Text>
      </Box>
      <Switch label="City" checked={false} onChange={() => {}} />
      <main style={{ gap: 4 }}>
        <a href="#paper">Paper</a>
      </main>
    </Stack>
  );
}
`;
test.use({ source });
// n0 is the outer Stack, n1 the inner one with n2 and n3, n4 the Box with n5.

const editor = (page: Page, name: string) =>
  page.getByRole("textbox", { name, exact: true });
const row = (studio: Studio, text: string | RegExp) =>
  studio.layers().filter({ hasText: text }).first();
/** Changes the Box, which nobody else touches. */
async function pad(studio: Studio, value: number) {
  await studio.field("padding").fill(String(value));
  await studio.field("padding").press("Enter");
}
const status = (page: Page) => page.locator(".studio-status > p[role=status]");

test("typing goes on in every kind of field while another window saves", async ({
  studio,
  page,
}) => {
  const other = await studio.another();
  await other.selectLayer(4);
  const fields: [
    layer: () => Locator,
    field: () => Locator,
    typed: [string, string],
    from: string,
    to: string,
  ][] = [
    [
      () => studio.layers().nth(1),
      () => studio.field("gap"),
      ["244", "5"],
      "gap={8}",
      "gap={245}",
    ],
    [
      () => studio.layers().nth(1),
      () => studio.field("width"),
      ["300", "1"],
      'align="start"',
      'align="start" width={301}',
    ],
    [
      () => row(studio, "Alpha"),
      () => editor(page, "Text"),
      ["Tell the truth", "s"],
      ">Alpha<",
      ">Tell the truts<",
    ],
    [
      () => row(studio, "City"),
      () => editor(page, "Label"),
      ["Fruit", "t"],
      'label="City"',
      'label="Fruit"',
    ],
    [
      () => studio.layers().nth(4),
      () => editor(page, "Background"),
      ["brand", "d"],
      'background="surface"',
      'background="brand"',
    ],
    [
      () => row(studio, "Paper"),
      () => editor(page, "Link"),
      ["/trends", "t"],
      'href="#paper"',
      'href="/trendt"',
    ],
  ];
  let padding = 16;
  for (const [layer, field, [typed, last], from, to] of fields) {
    const before = studio.read();
    expect(before).toContain(from);
    await layer().click();
    // The edit of the other window would be a change of the same layer.
    const same = from.startsWith("background");
    await other.selectLayer(same ? 1 : 4);
    await field().click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type(typed);
    let now = before;
    if (same) {
      await other.field("gap").fill("9");
      await other.field("gap").press("Enter");
      now = now.replace("gap={245}", "gap={9}");
    } else {
      await pad(other, ++padding);
      now = now.replace(/<Box padding=\{\d+\}/, `<Box padding={${padding}}`);
    }
    await expect.poll(studio.read).toBe(now);
    await expect(status(page)).toContainText("Window 2 changed");
    await expect(field()).toBeFocused();
    await expect(field()).toHaveValue(typed);
    // These would delete a layer, insert one or select others.
    await page.keyboard.press("Backspace");
    await page.keyboard.type(last);
    await page.keyboard.press("Enter");
    await studio.saved(now.replace(from, to));
    await expect(page.locator(".viewport")).toBeFocused();
    await expect(page.getByRole("alert")).toHaveCount(0);
  }
  await other.page.context().close();
});

test("what is typed waits while another window drags", async ({
  studio,
  page,
}) => {
  const other = await studio.another();
  await studio.selectLayer(1);
  const gap = studio.field("gap");
  await gap.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("24");
  await other.selectLayer(4);
  await other.dragBy(other.button("Resize right"), -30, 0);
  await expect(page.locator(".save-state")).toContainText("Window 2 is");

  // The field stays, and the others are closed.
  await expect(gap).toBeFocused();
  await expect(gap).toBeEnabled();
  await page.keyboard.type("4");
  await page.keyboard.press("Enter");
  await expect(gap).toHaveValue("244");
  await expect(status(page)).toContainText("What you typed is saved then");
  // Esc takes it back as always, and another value can wait instead.
  await page.keyboard.press("Escape");
  await expect(gap).toHaveValue("8");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("32");
  await page.keyboard.press("Enter");
  // It is still saved after somebody goes on with another layer.
  await studio.selectLayer(5);
  await expect(studio.field("width")).toBeDisabled();
  expect(studio.read()).toBe(source);
  await other.page.mouse.up();
  await expect.poll(studio.read).toContain("gap={32}");
  expect(studio.read()).toMatch(/<Box [^>]*width=\{/);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(studio.field("width")).toBeEnabled();
  await other.page.context().close();
});

test("Escape selects the old value before the next key", async ({
  studio,
  page,
}) => {
  // As on a slow machine, where the next keys come before a frame is drawn.
  await page.evaluate(() => {
    const draw = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (run) =>
      draw(() => setTimeout(() => run(performance.now()), 300));
  });
  const drawn = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
  const fields: [Locator, Locator, was: string, typed: string][] = [
    [studio.layers().nth(1), studio.field("gap"), "8", "32"],
    [row(studio, "Alpha"), editor(page, "Text"), "Alpha", "Hi"],
    [row(studio, "City"), editor(page, "Label"), "City", "Go"],
    [studio.layers().nth(4), editor(page, "Background"), "surface", "red"],
  ];
  for (const [layer, field, was, typed] of fields) {
    await layer.click();
    await field.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("24");
    await page.keyboard.press("Escape");
    await expect(field).toHaveValue(was);
    await page.keyboard.type(typed[0]);
    await drawn();
    await page.keyboard.type(typed.slice(1));
    await expect(field).toHaveValue(typed);
    await page.keyboard.press("Escape");
    await expect(field).toHaveValue(was);
  }
  expect(studio.read()).toBe(source);
});

test("a field that goes away saves or says why not, and its keys change nothing", async ({
  studio,
  page,
}) => {
  const other = await studio.another();
  // The other window turns the Stack into a Grid while its gap is typed.
  await studio.selectLayer(1);
  await studio.field("gap").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("24");
  await other.selectLayer(1);
  await other.page.getByRole("button", { name: "Change component" }).click();
  await other.page.getByRole("menuitem", { name: "Change to Grid" }).click();
  await expect.poll(studio.read).toContain("<Grid gap={8}");
  await expect(studio.layers().nth(1)).toContainText("Grid");
  await expect(page.getByRole("alert")).toContainText("Source changed");
  const turned = studio.read();
  for (const key of ["Backspace", "Delete", "Enter", "t", "ArrowDown"])
    await page.keyboard.press(key);
  await page.keyboard.press("Control+x");
  await page.keyboard.press("Control+d");
  await expect(status(page)).toContainText("The field you typed in is gone");
  await expect(page.locator(".text-editor")).toHaveCount(0);
  expect(studio.read()).toBe(turned);

  // After a click the keys are shortcuts again.
  await studio.selectLayer(1);
  await page.keyboard.press("Delete");
  await expect.poll(studio.read).not.toContain("<Grid");
  await other.page.context().close();
});

test("a name that is typed in Layers stays with its layer", async ({
  studio,
  page,
}) => {
  const other = await studio.another();
  await studio.selectLayer(5);
  await page.keyboard.press("F2");
  const name = editor(page, "Layer name");
  await expect(name).toBeFocused();
  await page.keyboard.type("Pri");
  // Every layer below gets another ID.
  await other.selectLayer(3);
  await other.page.keyboard.press("Control+d");
  await expect(studio.layers()).toHaveCount(10);
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Pri");
  await page.keyboard.type("ce");
  await other.selectLayer(1);
  await other.dragBy(other.button("Resize right"), 30, 0);
  await expect(page.locator(".save-state")).toContainText("Window 2 is");
  await expect(name).toBeFocused();
  await page.keyboard.press("Enter");
  await other.page.mouse.up();
  await expect
    .poll(studio.read)
    .toContain('<Text data-nox-name="Price">Delta</Text>');
  await other.page.context().close();
});

test.describe("while an agent has the file", () => {
  test.use({ agent: "scripted" });
  test("a field keeps what is typed until the draft is decided", async ({
    studio,
    page,
  }) => {
    const other = await studio.another();
    await studio.selectLayer(1);
    const gap = studio.field("gap");
    await gap.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("24");
    await other.page.keyboard.press("Control+j");
    const request = editor(other.page, "Request");
    await request.fill("Add a follow button");
    await request.press("Enter");
    await other.button("Run code").first().click();
    const review = other.page.getByRole("region", {
      name: "Ready for you to review",
    });
    await expect(review).toBeVisible({ timeout: 30_000 });
    await expect(gap).toBeFocused();
    await expect(gap).toHaveValue("24");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("8");
    await page.keyboard.press("Enter");
    await expect(gap).toHaveValue("28");
    await expect(status(page)).toContainText("What you typed is saved then");
    expect(studio.read()).toBe(source);
    await review.getByRole("button", { name: "Discard" }).click();
    await studio.saved(source.replace("gap={8}", "gap={28}"));
    await expect(gap).toBeFocused();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await other.page.context().close();
  });
});
