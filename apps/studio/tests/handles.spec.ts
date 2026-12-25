import { expect, test } from "./studio";

const card = (padding: string) => `import { Stack, Text } from "@lesomnus/nox";
export default () => (
  <Stack gap={8}${padding} width={300} height={120}>
    <Text>One</Text>
    <Text>Two</Text>
  </Stack>
);
`;

test.describe("a box with little padding", () => {
  test.use({ source: card(" padding={8}") });
  test("has the padding inside and its size at the edge", async ({
    studio,
    page,
  }) => {
    await page.keyboard.press("Control+0");
    await studio.selectLayer(0);
    const box = await studio.box(studio.node(0));
    const { x, y, width, height } = box;
    const at = (left: number, top: number) =>
      page.evaluate(
        ([x, y]) =>
          document.elementFromPoint(x, y)?.getAttribute("aria-label") ?? "",
        [left, top],
      );
    const middle = [x + width / 2, y + height / 2];
    for (const depth of [2, 4, 7]) {
      expect(await at(middle[0], y + depth)).toBe("Padding top");
      expect(await at(middle[0], y + height - depth)).toBe("Padding bottom");
      expect(await at(x + depth, middle[1])).toBe("Padding left");
      expect(await at(x + width - depth, middle[1])).toBe("Padding right");
    }
    for (const away of [-1, -4]) {
      expect(await at(middle[0], y + away)).toBe("Resize top");
      expect(await at(x + away, y + away)).toBe("Resize top left");
      expect(await at(x + width - away, middle[1])).toBe("Resize right");
    }
    // The middle of the strip is about the padding.
    await page.mouse.move(middle[0], y + 4);
    await page.mouse.down();
    await page.mouse.move(middle[0], y + 8, { steps: 4 });
    await page.mouse.up();
    await expect.poll(studio.read).toMatch(/paddingTop=\{12\}|top: 12/);
    expect(studio.read()).toContain("height={120}");

    // They stay at the edge while the box follows a drag.
    const edge = async () => {
      const own = (await studio.button("Resize right").boundingBox())!;
      const now = await studio.box(studio.node(0));
      return { width: now.width, off: own.x - (now.x + now.width) };
    };
    const { off } = await edge();
    expect(off).toBeCloseTo(-1, 0);
    await page.mouse.move(x + width + 2, middle[1]);
    await page.mouse.down();
    await page.mouse.move(x + width + 42, middle[1], { steps: 5 });
    await expect.poll(async () => (await edge()).width).not.toBe(width);
    await expect.poll(async () => (await edge()).off).toBeCloseTo(off, 0);
    await page.mouse.up();
    await expect.poll(studio.read).toMatch(/width=\{3[1-9]\d\}/);
  });
});

const rows = (names: string[]) => `import { Stack, Text } from "@lesomnus/nox";
export default () => (
  <Stack gap={0}>
${names.map((n) => `    <Text height={24}>${n}</Text>\n`).join("")}  </Stack>
);
`;
test.describe("zoomed out", () => {
  test.use({ source: rows(["One", "Two", "Three", "Four"]) });
  test("the rows around a thin one can still be selected", async ({
    studio,
    page,
  }) => {
    await page.keyboard.press("Control+0");
    const zoom = page.getByRole("button", { name: "Zoom" });
    const percent = async () => parseInt((await zoom.textContent())!);
    const levels = new Set<string>();
    for (let tries = 0; tries < 12 && (await percent()) > 15; tries++) {
      await page.keyboard.press("Control+Minus");
      levels.add((await zoom.textContent())!);
      await studio.click(studio.node(2), { modifiers: ["ControlOrMeta"] });
      await expect(studio.layers().nth(2)).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(studio.selection()).toBeVisible();
      for (const next of [3, 2, 1, 2]) {
        const { x, y } = await studio.center(studio.node(next));
        await page.keyboard.down("Control");
        await page.mouse.click(x, y);
        await page.keyboard.up("Control");
        await expect(studio.layers().nth(next)).toHaveAttribute(
          "aria-selected",
          "true",
        );
      }
      // Too small to resize by hand.
      const { height } = await studio.box(studio.node(2));
      await expect(page.locator(".handle")).toHaveCount(height < 6 ? 0 : 8);
    }
    expect(levels.size).toBeGreaterThan(2);
  });
});
