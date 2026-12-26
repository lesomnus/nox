import { board, line } from "./board";
import { expect, test } from "./studio";

test.use({ source: board() });

test("a typed value is saved when the selection or the mode changes", async ({
  studio,
  page,
}) => {
  const withGap = (gap: number) => board().replace("gap={8}", `gap={${gap}}`);
  const canvas = (await page.locator(".viewport").boundingBox())!;
  await studio.selectLayer(1);
  await studio.field("gap").fill("42");
  await page.mouse.click(canvas.x + 40, canvas.y + 40);
  await studio.saved(withGap(42));

  // Another element, by pressing on it.
  await studio.selectLayer(1);
  await studio.field("gap").fill("43");
  const delta = await studio.center(studio.node(6));
  await page.mouse.click(delta.x, delta.y);
  await studio.saved(withGap(43));
  await expect(studio.layers().nth(5)).toHaveAttribute("aria-selected", "true");

  // The mode, without the pointer.
  await studio.selectLayer(1);
  await studio.field("gap").fill("44");
  await page.keyboard.press("Control+e");
  await studio.saved(withGap(44)).catch(() => {});
  expect(studio.read()).toBe(withGap(44));
  await page.keyboard.press("Control+e");

  await studio.selectLayer(5);
  await page.getByRole("textbox", { name: "background" }).fill("#123456");
  await page.mouse.click(delta.x, canvas.y + 40);
  await studio.saved(
    withGap(44).replace(
      "<Box padding={16}>",
      '<Box padding={16} background="#123456">',
    ),
  );
});

test("text typed on the canvas is saved by a click elsewhere", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  await page.locator(".viewport").focus();
  await page.keyboard.press("Enter");
  await page.locator(".text-editor").fill("Second");
  const delta = await studio.center(studio.node(6));
  await page.mouse.click(delta.x, delta.y);
  await studio.saved(
    board(line("Alpha", ' size="sm"') + line("Second") + line("Gamma")),
  );
});

test("numbers take math and refusals are explained", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  const gap = studio.field("gap");
  for (const [typed, value] of [
    ["8+8", 16],
    ["24*2", 48],
    ["100/3", 33.33],
  ] as const) {
    await gap.fill(typed);
    await expect(studio.node(1)).toHaveCSS("row-gap", `${value}px`);
    await gap.press("Enter");
    await studio.saved(board().replace("gap={8}", `gap={${value}}`));
  }
  const saved = studio.read();
  const reason = page.locator(".field-reason");
  await gap.fill("-5");
  await gap.press("Enter");
  await expect(reason).toHaveText("Gap cannot be negative.");
  await gap.fill("abc");
  await expect(reason).toHaveCount(0);
  await gap.press("Enter");
  await expect(reason).toContainText("“abc” is not a number, a token (xs, sm");
  await expect(reason).toContainText(/\) or a CSS value such as 50%\.$/);
  // It stays to be corrected, and Escape takes it back.
  await expect(gap).toHaveValue("abc");
  await gap.press("Escape");
  await expect(gap).toHaveValue("33.33");
  await expect(reason).toHaveCount(0);
  const background = page.getByRole("textbox", { name: "background" });
  await background.fill("#12");
  await background.press("Enter");
  await expect(reason.last()).toContainText("“#12” is not a theme color");
  expect(studio.read()).toBe(saved);
});

test("a border takes the colors of the theme, and a number that is too large says so", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(5);
  await page
    .locator(".inspector-section", { hasText: "Appearance" })
    .getByRole("button", { name: "More" })
    .click();
  const border = page.getByRole("textbox", { name: "border" });
  await border.fill("2px dashed brand");
  await border.press("Enter");
  await studio.saved(
    board().replace(
      "<Box padding={16}>",
      '<Box padding={16} border="2px dashed var(--ui-brand-color)">',
    ),
  );
  await expect(border).toHaveValue("2px dashed brand");
  await expect(studio.node(5)).toHaveCSS("border-top-style", "dashed");
  await border.fill("2px dashed nothing");
  await border.press("Enter");
  await expect(page.getByRole("alert")).toContainText("1px solid line");

  await studio.selectLayer(1);
  await studio.field("gap").fill("1e9");
  await studio.field("gap").press("Enter");
  await expect(page.getByRole("alert")).toHaveText(
    "Use a number up to 100,000.",
  );
  await page.keyboard.press("Escape");
  await expect(studio.field("gap")).toHaveValue("8");
});

test("Enter saves and leads to the canvas, and Tab goes to the next field", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(1);
  const selected = studio.layers().nth(1);
  const gap = studio.field("gap");
  await gap.fill("12");
  await gap.press("Enter");
  await studio.saved(board().replace("gap={8}", "gap={12}"));
  await expect(page.getByRole("region", { name: "Canvas" })).toBeFocused();
  await gap.press("ArrowUp");
  await page.keyboard.press("Tab");
  await studio.saved(board().replace("gap={8}", "gap={13}"));
  await expect(gap).not.toBeFocused();
  await expect(page.locator(".inspector-section :focus")).toHaveCount(1);
  await expect(selected).toHaveAttribute("aria-selected", "true");

  // Undo is for the file while nothing is being typed.
  await gap.focus();
  await page.keyboard.press("Control+z");
  await studio.saved(board().replace("gap={8}", "gap={12}"));

  // After a refusal, Escape restores the field, and what is typed next is for the same layer.
  await gap.fill("abc");
  await gap.press("Enter");
  await expect(page.locator(".field-reason")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(gap).toHaveValue("12");
  await expect(gap).toBeFocused();
  await expect(selected).toHaveAttribute("aria-selected", "true");
  await gap.fill("9");
  await gap.press("Enter");
  await studio.saved(board().replace("gap={8}", "gap={9}"));
  // Without anything typed it leaves the field, and still not the layer.
  await gap.focus();
  await page.keyboard.press("Escape");
  await expect(gap).not.toBeFocused();
  await expect(selected).toHaveAttribute("aria-selected", "true");
});

test("Enter and Escape do the same in the text of a layer", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(3);
  const content = page.getByRole("textbox", { name: "Text", exact: true });
  await content.fill("Better");
  await content.press("Enter");
  await studio.saved(board().replace("Beta", "Better"));
  await expect(page.getByRole("region", { name: "Canvas" })).toBeFocused();
  await content.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Best");
  await page.keyboard.press("Escape");
  await expect(content).toHaveValue("Better");
  await expect(content).toBeFocused();
  await expect(studio.layers().nth(3)).toHaveAttribute("aria-selected", "true");
});

test("Escape does not take the focus back from the next field", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(5);
  const padding = studio.field("padding");
  const radius = studio.field("radius");
  await padding.fill("99");
  const next = (await radius.elementHandle())!;
  // Both within one frame of the browser.
  await padding.evaluate(async (field, next) => {
    field.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    // React takes a real key in before anything else happens.
    await Promise.resolve();
    (next as HTMLElement).focus();
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
  }, next);
  await expect(padding).toHaveValue("16");
  await expect(radius).toBeFocused();
  await page.keyboard.type("7");
  await expect(radius).toHaveValue("7");
});
