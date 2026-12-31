import { expect } from "@playwright/test";
import { test } from "./sparkle-gl";

test.use({
  launchOptions: {
    args: [
      "--no-zygote",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--renderer-process-limit=1",
    ],
  },
});

test("LinkButton retains keyboard navigation and a clean accessible name", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=components-linkbutton--default&viewMode=story",
  );
  const link = page.getByRole("link", {
    name: "Personal account",
    exact: true,
  });
  await expect(link).toHaveAttribute("href", "#account");
  await link.focus();
  await link.press("Enter");
  await expect(page).toHaveURL(/#account$/);
  await page.goto(
    "/iframe.html?id=components-linkbutton--truncated&viewMode=story",
  );
  await expect(page.getByRole("link")).toHaveAccessibleName(
    "A long account name that does not fit inside this link",
  );
});

test("a table LinkButton spaces its icon evenly and presses only the text", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=components-linkbutton--table-icon&viewMode=story",
  );
  const link = page.getByRole("link", { name: "Release notes oak" });
  const label = link.getByText("Release notes", { exact: true });
  await expect(label).toBeVisible();
  const icon = link.locator("svg").first();
  const buttonBox = (await link.boundingBox())!;
  const iconBox = (await icon.boundingBox())!;
  const labelBox = (await label.boundingBox())!;
  const iconSize = await link.evaluate((node) =>
    parseFloat(getComputedStyle(node).getPropertyValue("--ui-icon-size")),
  );
  expect(iconBox).toMatchObject({ width: iconSize, height: iconSize });
  expect(iconBox.x - buttonBox.x).toBeGreaterThan(0);
  expect(iconBox.x - buttonBox.x).toBeCloseTo(
    labelBox.x - (iconBox.x + iconBox.width),
  );

  await label.hover();
  await page.mouse.down();
  try {
    await expect
      .poll(async () => (await label.boundingBox())!.width)
      .toBeLessThan(labelBox.width);
    expect(await icon.boundingBox()).toEqual(iconBox);
    // The arrow belongs to the content around the label, which stays.
    expect(
      await label.evaluate(
        (node) => getComputedStyle(node.closest(".button-content")!).transform,
      ),
    ).toBe("none");
    expect(await link.boundingBox()).toEqual(buttonBox);
  } finally {
    await page.mouse.up();
  }
  await expect(page).toHaveURL(/#oak$/);
});

test("Skeleton has stable dimensions and honors reduced motion", async ({
  page,
}) => {
  const start = new Date("2026-01-01T00:00:00Z");
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 60_000));
  await page.goto(
    "/iframe.html?id=components-skeleton--own-surface&viewMode=story",
  );
  const placeholder = page.locator(
    '#storybook-root [aria-hidden="true"][data-variant="text"]',
  );
  await expect(placeholder).toBeVisible();
  const before = (await placeholder.boundingBox())!;
  const canvas = placeholder.locator("canvas[data-ink-sparkle]");
  await expect(canvas).toHaveAttribute("data-renderer", "webgl2");
  const frame = () =>
    canvas.evaluate((node) => {
      const gl = (node as HTMLCanvasElement).getContext("webgl2")!;
      const program = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram;
      return Array.from(
        gl.getUniform(
          program,
          gl.getUniformLocation(program, "u_composite_1")!,
        ) as Float32Array,
      );
    });
  await page.clock.runFor(250);
  await page.emulateMedia({ reducedMotion: "reduce" });
  // InkSparkle draws one static frame for reduced motion and stops its clock.
  await expect.poll(async () => (await frame())[3]).toBeGreaterThan(0.6);
  const still = await frame();
  await page.clock.runFor(2000);
  expect(await frame()).toEqual(still);
  const after = (await placeholder.boundingBox())!;
  expect(after.width).toBe(before.width);
  expect(after.height).toBe(before.height);
  await page.goto("/iframe.html?id=components-skeleton--circle&viewMode=story");
  const circle = page.locator('#storybook-root [data-variant="circle"]');
  await expect(circle).toHaveCSS("width", "40px");
  await expect(circle).toHaveCSS("height", "40px");
});

test("a link in a text is part of it, and an arrow alone is in the middle", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=components-linkbutton--in-text&viewMode=story",
  );
  const long = page.getByRole("link", { name: "a person with a long name" });
  const look = await long.evaluate((node) => {
    const css = getComputedStyle(node);
    const text = getComputedStyle(node.parentElement!);
    return {
      lines: node.getClientRects().length,
      border: css.borderTopWidth,
      underline: css.textDecorationLine,
      same: css.fontSize === text.fontSize && css.color === text.color,
    };
  });
  expect(look).toEqual({
    lines: 2,
    border: "0px",
    underline: "underline",
    same: true,
  });
  await page.goto(
    "/iframe.html?id=components-linkbutton--only-arrow&viewMode=story",
  );
  const link = page.getByRole("link", { name: "Show the account" });
  const box = (await link.boundingBox())!;
  const arrow = (await link.locator("svg").boundingBox())!;
  expect(arrow.x + arrow.width / 2).toBeCloseTo(box.x + box.width / 2, 1);
  expect(arrow.y + arrow.height / 2).toBeCloseTo(box.y + box.height / 2, 1);
});

test("a plain table link has a surface only under the pointer", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=components-linkbutton--plain-table-rows&viewMode=story",
  );
  const link = page.getByRole("link", { name: /Release notes/ });
  const alpha = () =>
    link.evaluate((node) => {
      const color = getComputedStyle(node).backgroundColor;
      return color === "rgba(0, 0, 0, 0)" ? 0 : 1;
    });
  expect(await alpha()).toBe(0);
  // Its words start where the head of the column does.
  const head = page.getByRole("columnheader", { name: "Name" });
  const start = await head.evaluate(
    (node) =>
      node.getBoundingClientRect().left +
      parseFloat(getComputedStyle(node).paddingLeft),
  );
  const label = link.getByText("Release notes", { exact: true });
  expect((await label.boundingBox())!.x).toBeCloseTo(start, 1);
  await link.hover();
  await expect.poll(alpha).toBe(1);
});
