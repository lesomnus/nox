import { readFileSync } from "node:fs";
import { board, line } from "./board";
import { expect, test } from "./studio";

test.describe("a tall screen", () => {
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";
export default () => <Stack><Text>Top</Text><div style={{ height: 4000 }} /><Text>End</Text></Stack>;
`,
  });
  test("opens at its top, and the shortcuts fit it and the selection", async ({
    studio,
    page,
  }) => {
    const canvas = (await page.locator(".viewport").boundingBox())!;
    const art = page.locator(".art");
    const top = async () => (await art.boundingBox())!.y - canvas.y;
    await expect.poll(top).toBeCloseTo(64, 0);
    expect((await art.boundingBox())!.width).toBeGreaterThan(400);
    await page.keyboard.press("Shift+Digit1");
    const whole = (await art.boundingBox())!;
    expect(whole.y + whole.height).toBeLessThan(canvas.y + canvas.height);
    // The label is not cut in the middle of a number.
    const size = page.locator(".frame-size");
    await expect(size).toHaveText(/^480 × 4\d{3}$/);
    expect(
      await size.evaluate((node) => {
        const label = node.closest(".frame-label")!;
        return label.scrollWidth - label.clientWidth;
      }),
    ).toBeLessThanOrEqual(0);
    await studio.selectLayer(2);
    await page.keyboard.press("Shift+Digit2");
    const text = await studio.box(studio.node(2));
    expect(text.y).toBeGreaterThan(canvas.y);
    expect(text.y + text.height).toBeLessThan(canvas.y + canvas.height);
  });
});

test.describe("the gallery", () => {
  test.use({
    source: readFileSync("apps/studio/fixtures/gallery.tsx", "utf8"),
  });
  test("is in view as a whole when it opens", async ({ studio, page }) => {
    await expect(studio.layers().first()).toBeVisible();
    const inView = async () => {
      const canvas = (await page.locator(".viewport").boundingBox())!;
      const art = (await page.locator(".art").boundingBox())!;
      return (
        art.y >= canvas.y + 20 &&
        art.y + art.height <= canvas.y + canvas.height &&
        art.height > 100
      );
    };
    await expect.poll(inView).toBe(true);
  });
});

test.describe("a long list", () => {
  const many = Array.from({ length: 30 }, (_, i) => line(`Row ${i}`)).join("");
  test.use({ source: board(many) });
  test("shows places to insert only next to the pointer", async ({
    studio,
    page,
  }) => {
    const shown = () =>
      page
        .locator(".insert-slot span, .spacing")
        .evaluateAll(
          (nodes) =>
            nodes.filter((n) => getComputedStyle(n).opacity !== "0").length,
        );
    await studio.selectLayer(1);
    await expect(page.locator(".insert-slot")).toHaveCount(31);
    expect(await shown()).toBe(0);
    const row = await studio.box(studio.node(6));
    await page.mouse.move(row.x + 5, row.y + 2);
    await expect.poll(shown).toBeGreaterThan(0);
    expect(await shown()).toBeLessThanOrEqual(4);
  });
});

test.describe("the canvas", () => {
  test.use({ source: board() });
  test("has an outline only when Tab leads to it", async ({ studio, page }) => {
    const outline = () =>
      page
        .locator(".viewport")
        .evaluate((node) => getComputedStyle(node, "::after").boxShadow);
    await studio.click(studio.node(1));
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await page.locator(".viewport").focus();
    await page.keyboard.press("Escape");
    expect(await outline()).toBe("none");
    await page.locator(".viewport").evaluate((node) => {
      const before = document.createElement("button");
      node.before(before);
      before.focus();
    });
    await page.keyboard.press("Tab");
    await expect(page.locator(".viewport")).toBeFocused();
    expect(await outline()).not.toBe("none");
  });

  test("Preview ends with Ctrl+E while the app has the keyboard", async ({
    studio,
    page,
  }) => {
    await page.keyboard.press("p");
    await studio.screen().getByText("Alpha").click();
    await expect(page.getByRole("radio", { name: "Preview" })).toBeChecked();
    await page.keyboard.press("Control+e");
    await expect(page.getByRole("radio", { name: "Design" })).toBeChecked();
    // The help says which one works where.
    await page.keyboard.press("?");
    await expect(page.getByRole("dialog")).toContainText("also inside the app");
  });
});

const layer = `import { Layer, LayerItem, Stack } from "@lesomnus/nox";
export default () => <Stack padding={40}>
  <Layer width={300} height={200}>
    <LayerItem anchor="top-left" x={60} y={60}><div style={{ width: 24, height: 16, background: "red" }} /></LayerItem>
  </Layer>
</Stack>;
`;
test.describe("dragging in a Layer", () => {
  test.use({ source: layer });
  test("labels do not cover each other", async ({ studio, page }) => {
    await page.keyboard.press("Control+0");
    await studio.selectLayer(2);
    await studio.dragBy(studio.node(2), 11, 7);
    const badge = page.locator(".size-badge");
    await expect(badge).toHaveText("X 71, Y 67");
    await expect(page.locator(".pointer-badge")).toBeHidden();
    const labels = await page
      .locator(".size-badge, .distance span")
      .evaluateAll((nodes) =>
        nodes.map((n) => {
          const { left, right, top, bottom } = n.getBoundingClientRect();
          return { left, right, top, bottom };
        }),
      );
    expect(labels).toHaveLength(3);
    labels.forEach((a, i) =>
      labels.slice(i + 1).forEach((b) => {
        const apart =
          a.right <= b.left ||
          b.right <= a.left ||
          a.bottom <= b.top ||
          b.bottom <= a.top;
        expect(apart).toBe(true);
      }),
    );
    await page.keyboard.press("Escape");
    await page.mouse.up();
  });
});

test.describe("sizes of several layers", () => {
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";
export default () => <Stack align="start"><Text>A</Text><Text>Another one</Text></Stack>;
`,
  });
  test("are Mixed when they differ", async ({ studio, page }) => {
    await studio.selectLayer(1);
    await studio
      .layers()
      .nth(2)
      .click({ modifiers: ["Shift"] });
    await expect(studio.field("width")).toHaveAttribute("placeholder", "Mixed");
    await expect(studio.field("height")).toHaveAttribute(
      "placeholder",
      /^\d+$/,
    );
  });
});

test.describe("a single layer", () => {
  test.use({
    source: `import { Stack } from "@lesomnus/nox";
export default () => <Stack padding={20} />;
`,
  });
  test("is counted as one", async ({ studio, page }) => {
    await expect(studio.layers()).toHaveCount(1);
    await expect(page.locator(".inspector-title small")).toHaveText("1 layer");
  });
});

test.describe("a small window", () => {
  test.use({ viewport: { width: 1024, height: 720 } });
  test("has the whole frame in view, also when a large one was left before", async ({
    studio,
    page,
  }) => {
    /** How much of the frame is outside of the canvas, on the side where it is more. */
    const hidden = async () => {
      const canvas = (await page.locator(".viewport").boundingBox())!;
      const art = (await page.locator(".art").boundingBox())!;
      return Math.max(
        canvas.x - art.x,
        art.x + art.width - canvas.x - canvas.width,
      );
    };
    await expect(studio.selection()).toHaveCount(0);
    await expect.poll(hidden).toBeLessThan(0);
    await page.waitForTimeout(2500);
    expect(await hidden()).toBeLessThan(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.keyboard.press("Control+0");
    await expect.poll(hidden).toBeLessThan(0);
    // The view is saved a moment later.
    await page.waitForTimeout(500);
    const { url } = studio;
    await page.goto("about:blank");
    await page.setViewportSize({ width: 1024, height: 720 });
    await page.goto(url);
    await expect(studio.layers().first()).toBeVisible({ timeout: 20000 });
    await expect(page.locator(".art[data-ready]")).toBeVisible();
    await expect.poll(hidden).toBeLessThan(0);
    // So does a window that gets smaller.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.keyboard.press("Control+0");
    await expect.poll(hidden).toBeLessThan(0);
    await page.setViewportSize({ width: 1024, height: 720 });
    await expect.poll(hidden).toBeLessThan(0);
  });
  test("can be zoomed before the page hears of its new size", async ({
    studio,
    page,
  }) => {
    const middle = async (part: string) => {
      const box = (await page.locator(part).boundingBox())!;
      return box.x + box.width / 2;
    };
    const off = async () =>
      Math.abs((await middle(".art")) - (await middle(".viewport")));
    // The key is handled first, as happens now and then on a fast machine.
    await page.addInitScript(() =>
      window.addEventListener("resize", (e) => {
        if (innerWidth !== 1440 || !e.isTrusted) return;
        e.stopImmediatePropagation();
        const key = { key: "0", code: "Digit0", ctrlKey: true, bubbles: true };
        document.body.dispatchEvent(new KeyboardEvent("keydown", key));
        setTimeout(() => window.dispatchEvent(new Event("resize")), 100);
      }),
    );
    await page.reload();
    await expect(studio.layers().first()).toBeVisible({ timeout: 20000 });
    await studio.loaded();
    await expect.poll(off).toBeLessThan(2);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(studio.button("Zoom 100%")).toBeVisible();
    await expect.poll(off).toBeLessThan(2);
    await page.waitForTimeout(300);
    expect(await off()).toBeLessThan(2);
  });
});

test.describe("Space and a drag", () => {
  test.use({ source: board() });
  test("move the canvas wherever the focus is, except in text", async ({
    studio,
    page,
  }) => {
    const art = page.locator(".art");
    const canvas = (await page.locator(".viewport").boundingBox())!;
    const from = { x: canvas.x + 60, y: canvas.y + canvas.height - 60 };
    const pan = async () => {
      const before = (await art.boundingBox())!;
      await page.mouse.move(from.x - 5, from.y);
      await page.mouse.move(from.x, from.y);
      await page.keyboard.down("Space");
      await expect(page.locator(".viewport")).toHaveAttribute("data-hand");
      await page.mouse.down();
      await page.mouse.move(from.x + 40, from.y - 20, { steps: 4 });
      await page.mouse.up();
      await page.keyboard.up("Space");
      await expect(page.locator(".viewport")).not.toHaveAttribute("data-hand");
      const after = (await art.boundingBox())!;
      expect(after.x - before.x).toBeCloseTo(40, 0);
      expect(after.y - before.y).toBeCloseTo(-20, 0);
      await expect(studio.layers().nth(3)).toHaveAttribute(
        "aria-selected",
        "true",
      );
    };
    // A row of Layers, a toggle, whose state stays, a menu that was used, and a checkbox.
    await studio.selectLayer(3);
    await pan();
    const code = page.locator(".docked").getByRole("button", { name: "Code" });
    await code.click();
    await expect(code).toHaveAttribute("aria-pressed", "true");
    await code.click();
    await expect(code).toHaveAttribute("aria-pressed", "false");
    await pan();
    await expect(code).toHaveAttribute("aria-pressed", "false");
    await page.getByRole("combobox", { name: "Screen" }).click();
    await page.keyboard.press("Escape");
    await pan();

    // Somebody who goes to a button with Tab presses it, wherever the pointer rests.
    await code.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(code).toBeFocused();
    await page.keyboard.press("Space");
    await expect(code).toHaveAttribute("aria-pressed", "true");
    // Text keeps its spaces.
    const content = page.getByRole("textbox", { name: "Text", exact: true });
    await content.click();
    await page.mouse.move(from.x, from.y - 200);
    await page.keyboard.press("End");
    await page.keyboard.type(" and more");
    await expect(content).toHaveValue("Beta and more");
    await page.keyboard.press("Escape");
    expect(studio.read()).toBe(board());
  });
});

test.describe("the name of a hovered element", () => {
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";
export default function Names() {
  return (
    <Stack gap={8} padding={40} width={400}>
      <Stack direction="row" gap={8}>
        <Text>Lin</Text>
        <Text>Park</Text>
      </Stack>
      <Text>There is no room for the size below the names</Text>
    </Stack>
  );
}
`,
  });
  test("is not drawn over the size of the selection", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(2);
    const badge = page.locator(".selection .size-badge");
    await expect(badge).toBeVisible();
    await studio.layers().nth(1).hover();
    await expect(page.locator(".hover .name-tag")).toHaveText("Stack");
    await expect(badge).toBeHidden();
    // The text below is out of its way.
    await studio.layers().nth(4).hover();
    await expect(badge).toBeVisible();
  });
});
