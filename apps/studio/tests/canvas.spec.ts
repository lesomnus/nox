import { expect, profile, test } from "./studio";

test("wheel pans, Ctrl+wheel zooms at the pointer and the view persists", async ({
  studio,
  page,
}) => {
  const art = page.locator(".art");
  const start = (await art.boundingBox())!;
  const at = { x: start.x + 100, y: start.y + 40 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(30, 50);
  await expect
    .poll(async () => (await art.boundingBox())!.y)
    .toBeCloseTo(start.y - 50, 0);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -100);
  await page.keyboard.up("Control");
  await expect(page.getByRole("button", { name: "Zoom" })).toHaveText("128%");
  const zoomed = (await art.boundingBox())!;
  const scale = zoomed.width / start.width;
  // The content under the pointer stays there.
  expect((at.x - zoomed.x) / scale).toBeCloseTo(130, 0);
  expect((at.y - zoomed.y) / scale).toBeCloseTo(90, 0);

  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(at.x + 40, at.y + 25, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  const panned = (await art.boundingBox())!;
  expect(panned.x).toBeCloseTo(zoomed.x + 40, 0);
  await expect(studio.selection()).toHaveCount(0);

  await studio.selectLayer(3);
  const kept = (await art.boundingBox())!;
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("nox.studio")))
    .toContain('"selected":"n3"');
  await page.reload();
  await expect(studio.layers().nth(3)).toHaveAttribute("aria-selected", "true");
  const restored = (await art.boundingBox())!;
  expect(restored.x).toBeCloseTo(kept.x, 0);
  expect(restored.width).toBeCloseTo(kept.width, 0);

  await page.locator("body").press("Control+0");
  await expect(page.getByRole("button", { name: "Zoom" })).toHaveText("100%");
  await page.keyboard.press("Shift+Digit1");
  const area = (await page.locator(".viewport").boundingBox())!;
  const fitted = (await art.boundingBox())!;
  expect(fitted.x + fitted.width / 2).toBeCloseTo(area.x + area.width / 2, -1);
  expect(studio.read()).toBe(profile);
});

test("the frame tests 320, 480, 960 and dragged widths", async ({
  studio,
  page,
}) => {
  const responsive = `import { Grid, Text } from "@lesomnus/nox";
export default function Sample(){return <Grid columns={2} below={{width:480, columns:1}}><Text>A</Text><Text>B</Text></Grid>}`;
  await studio.writeOutside(responsive);
  const grid = studio.node(0);
  await expect(grid).toHaveCSS("display", "grid");
  const toolbar = page.getByRole("toolbar", { name: "Studio" });
  for (const width of [320, 480, 960]) {
    await toolbar.getByRole("radio", { name: String(width) }).check();
    await expect(grid).toHaveCSS(
      "grid-template-columns",
      width < 480 ? `${width}px` : `${width / 2}px ${width / 2}px`,
    );
  }
  await toolbar.getByLabel("Custom frame width").fill("500");
  await page.keyboard.press("Enter");
  await expect(grid).toHaveCSS("width", "500px");
  await page.keyboard.press("Tab");
  await studio.dragBy(
    page.getByRole("separator", { name: "Resize frame" }),
    -60,
    0,
  );
  await page.mouse.up();
  await expect(grid).toHaveCSS("grid-template-columns", "440px");
  expect(studio.read()).toBe(responsive);
});

test("help lists the shortcuts and the theme applies to the screen", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await page.keyboard.press("?");
  await expect(
    page.getByRole("dialog", { name: "Keyboard shortcuts" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await studio.button("Theme").click();
  await page
    .getByRole("group", { name: "Studio theme" })
    .getByRole("menuitemcheckbox", { name: "Light" })
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-ui-theme", "light");
  await expect(studio.screen().locator("html")).toHaveAttribute(
    "data-ui-theme",
    "light",
  );
});
