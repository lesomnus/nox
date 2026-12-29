import { board } from "./board";
import { expect, test } from "./studio";

test.use({ source: board() });

test("frames of several widths show and edit the same screen", async ({
  studio,
  page,
}) => {
  await page
    .getByRole("toolbar", { name: "Studio" })
    .getByRole("button", { name: "Compare widths" })
    .click();
  const arts = page.locator(".art");
  await expect(arts).toHaveCount(3);
  for (const [i, width] of ["320px", "480px", "960px"].entries())
    await expect(arts.nth(i)).toHaveCSS("width", width);
  await studio.loaded();
  // All of them are in view.
  const canvas = (await page.locator(".viewport").boundingBox())!;
  const last = (await arts.nth(2).boundingBox())!;
  expect(last.x + last.width).toBeLessThan(canvas.x + canvas.width);

  // A click in another frame works there.
  await studio.loaded();
  const at = await studio.box(studio.node(1, 2));
  await page.mouse.click(at.x + 4, at.y + 4);
  await expect(arts.nth(2)).toHaveAttribute("data-active", "true");
  const box = (await studio.selection().boundingBox())!;
  expect(box.x).toBeCloseTo(at.x, 0);
  await expect(page.locator(".echo")).toHaveCount(2);
  await studio.field("gap").fill("30");
  for (const i of [0, 1, 2])
    await expect(studio.node(1, i)).toHaveCSS("row-gap", "30px");
  await studio.field("gap").press("Enter");
  await studio.saved(board().replace("gap={8}", "gap={30}"));

  await studio.button("Close frame at 320").click();
  await expect(arts).toHaveCount(2);
  await expect(page.locator(".art[data-active=true]")).toHaveCSS(
    "width",
    "960px",
  );
  await page.waitForTimeout(300);
  await page.reload();
  await expect(arts).toHaveCount(2);
  await page
    .getByRole("toolbar", { name: "Studio" })
    .getByRole("button", { name: "Compare widths" })
    .click();
  await expect(arts).toHaveCount(1);
});

test("the other frames stay in view when one gets another width", async ({
  studio,
  page,
}) => {
  const bar = page.getByRole("toolbar", { name: "Studio" });
  await bar.getByRole("button", { name: "Compare widths" }).click();
  const arts = page.locator(".art");
  await expect(arts).toHaveCount(3);
  await studio.loaded();
  const inView = async () => {
    const canvas = (await page.locator(".viewport").boundingBox())!;
    for (const art of await arts.all()) {
      const box = (await art.boundingBox())!;
      if (box.x < canvas.x || box.x + box.width > canvas.x + canvas.width)
        return false;
    }
    return true;
  };
  await expect.poll(inView).toBe(true);
  const width = bar.getByRole("spinbutton", { name: "Custom frame width" });
  await width.fill("1280");
  await width.press("Enter");
  await expect(page.locator(".art[data-active=true]")).toHaveCSS(
    "width",
    "1280px",
  );
  await expect.poll(inView).toBe(true);
});

test("rulers measure from the frame and mark the selection", async ({
  studio,
  page,
}) => {
  await page.keyboard.press("Control+0");
  await studio.selectLayer(1);
  const marks = page.locator('.ruler[data-axis="x"] text[data-mark]');
  await expect(marks).toHaveText(["20", "380"]);
  const node = await studio.box(studio.node(1));
  const mark = (await page
    .locator('.ruler[data-axis="x"] .ruler-mark')
    .boundingBox())!;
  expect(mark.x).toBeCloseTo(node.x, 0);
  expect(mark.width).toBeCloseTo(node.width, 0);
  await page.keyboard.press("Shift+R");
  await expect(page.locator(".ruler")).toHaveCount(0);
});
