import { expect, profile, test } from "./studio";

test("a handle previews live, cancels with Escape and saves once", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  const card = studio.node(0);
  await studio.dragBy(studio.button("Resize right"), 40, 0);
  await expect(card).toHaveCSS("width", "460px");
  await expect(studio.field("width")).toHaveValue("460");
  expect(studio.read()).toBe(profile);
  await page.keyboard.press("Escape");
  await expect(card).toHaveCSS("width", "420px");
  await page.mouse.up();
  expect(studio.read()).toBe(profile);

  // The same distance on screen is half the size at 200%.
  await page.keyboard.press("Shift+Digit1");
  const zoom = page.getByRole("button", { name: "Zoom" });
  for (const text of ["150%", "200%"]) {
    await page.keyboard.press("Control+=");
    await expect(zoom).toHaveText(text);
  }
  const edge = studio.button("Resize right");
  const box = (await edge.boundingBox())!;
  await page.mouse.move(box.x + 4, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x - 36, box.y + 40, { steps: 4 });
  await page.mouse.up();
  await studio.saved(profile.replace("width={420}", "width={400}"));
});

test("a corner changes both sizes in one undo step", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  const height = (await studio.node(0).boundingBox())!.height;
  await studio.dragBy(studio.button("Resize bottom right"), 20, 30);
  await page.mouse.up();
  const both = profile
    .replace("width={420}", "width={440}")
    .replace(
      'background="#232427"',
      `background="#232427" height={${Math.round(height) + 30}}`,
    );
  await studio.saved(both);
  await studio.button("Undo").click();
  await studio.saved(profile);
  await expect(studio.button("Undo")).toBeDisabled();
  await studio.button("Redo").click();
  await studio.saved(both);
  await expect(studio.button("Redo")).toBeDisabled();
});

test.describe("elements without editable sizes", () => {
  test.use({ source: profile.replace("width={420}", "width={name.length}") });
  test("only offer handles for unlocked dimensions", async ({ studio }) => {
    await studio.selectLayer(0);
    await expect(studio.button("Resize bottom")).toBeVisible();
    await expect(studio.button("Resize right")).toHaveCount(0);
    await studio.selectLayer(4);
    await expect(studio.page.locator(".handle")).toHaveCount(0);
  });
});
