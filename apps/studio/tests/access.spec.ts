import type { Locator } from "@playwright/test";
import { board, line } from "./board";
import { expect, test } from "./studio";

test.describe("the keyboard", () => {
  test.use({ source: board() });
  test("Tab walks the siblings once and then leaves the canvas", async ({
    studio,
    page,
  }) => {
    await studio.selectLayer(3);
    await page.locator(".viewport").focus();
    await page.keyboard.press("Tab");
    await expect(studio.layers().nth(4)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.locator(".viewport")).toBeFocused();
    const inProperties = () =>
      page.evaluate(
        () => !!document.activeElement?.closest('[aria-label="Properties"]'),
      );
    for (let i = 0; i < 6 && !(await inProperties()); i++)
      await page.keyboard.press("Tab");
    expect(await inProperties()).toBe(true);
    await expect(studio.layers().nth(4)).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

const comment = "        {/* the last one */}\n";
test.describe("comments between siblings", () => {
  const gamma = line("Gamma");
  const alpha = line("Alpha", ' size="sm"');
  test.use({ source: board(alpha + line("Beta") + comment + gamma) });
  test("do not stop reordering with the keyboard", async ({ studio, page }) => {
    await studio.selectLayer(4);
    await page.keyboard.press("Alt+ArrowUp");
    await expect
      .poll(() => studio.read().match(/Alpha|Beta|Gamma/g))
      .toEqual(["Alpha", "Gamma", "Beta"]);
    expect(studio.read()).toContain(comment);
    await expect(studio.layers().nth(3)).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

test.describe("labels", () => {
  test.use({ source: board() });
  /** Contrast of a text with what is painted behind it. */
  const contrast = (target: Locator) =>
    target.evaluate((node) => {
      const canvas = document.createElement("canvas").getContext("2d", {
        willReadFrequently: true,
      })!;
      const read = (color: string) => {
        canvas.clearRect(0, 0, 1, 1);
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
        return [...canvas.getImageData(0, 0, 1, 1).data];
      };
      let back = [0, 0, 0, 0];
      // The overlay is above the canvas, not inside of it.
      let at: Element | null = node.closest(".overlay")
        ? document.querySelector(".viewport")
        : node;
      for (; at && back[3] < 255; at = at.parentElement)
        back = read(getComputedStyle(at).backgroundColor);
      const light = ([r, g, b]: number[]) =>
        [r, g, b]
          .map((c) => c / 255)
          .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
          .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
      const pair = [light(read(getComputedStyle(node).color)), light(back)];
      return (Math.max(...pair) + 0.05) / (Math.min(...pair) + 0.05);
    });
  test("have enough contrast in both themes and name what they show", async ({
    studio,
    page,
  }) => {
    await page.getByRole("button", { name: "Code", exact: true }).click();
    const size = page.locator(".frame-size");
    const number = page.locator(".code-number").first();
    for (const theme of ["Light", "Dark"]) {
      expect(await contrast(size)).toBeGreaterThanOrEqual(4.5);
      expect(await contrast(number)).toBeGreaterThanOrEqual(4.5);
      await page.getByRole("button", { name: "Theme", exact: true }).click();
      await page
        .getByRole("group", { name: "Studio theme" })
        .getByRole("menuitemcheckbox", { name: theme })
        .click();
      await page.waitForTimeout(400);
    }
    const zoom = page.locator(".zoom");
    await expect(zoom).toHaveAccessibleName(`Zoom ${await zoom.innerText()}`);
    const frame = page.locator(".frame-label");
    await expect(frame).toHaveAccessibleName(
      /^profile 480 × \d+, select frame$/,
    );
    await expect(
      page.getByRole("radio", { name: "480" }).first(),
    ).toBeAttached();
    const code = page.getByRole("region", { name: "Source code" });
    await code.focus();
    await expect(code).toBeFocused();
    expect(studio.read()).toBe(board());
  });
});

test.describe("the canvas", () => {
  test.use({ source: board() });
  test("keeps what matters in sight", async ({ studio, page }) => {
    // The next element is right below the first one, and nothing is above it.
    await page.keyboard.press("Control+0");
    await studio.selectLayer(2);
    const badge = (await page.locator(".size-badge").boundingBox())!;
    const beta = await studio.box(studio.node(3));
    expect(badge.y + badge.height).toBeLessThanOrEqual(beta.y);

    await page.keyboard.press("/");
    const backdrop = await page.getByRole("dialog").evaluate((d) => {
      const style = getComputedStyle(d, "::backdrop");
      return [style.backgroundColor, style.backdropFilter];
    });
    expect(backdrop).toEqual(["rgba(0, 0, 0, 0)", "none"]);
    await page.keyboard.press("Escape");

    await page.keyboard.press("Shift+Digit1");
    const middle = async () => {
      const canvas = (await page.locator(".viewport").boundingBox())!;
      const art = (await page.locator(".art").boundingBox())!;
      return art.x + art.width / 2 - canvas.x - canvas.width / 2;
    };
    expect(Math.abs(await middle())).toBeLessThan(2);
    const { width, height } = page.viewportSize()!;
    await page.setViewportSize({ width: width + 240, height });
    await expect.poll(async () => Math.abs(await middle())).toBeLessThan(2);
  });
});
