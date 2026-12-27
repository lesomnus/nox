import { expect, profile, test } from "./studio";

const external = profile.replace("gap={16}", "gap={20}");

test("an edit based on an old file is rejected and explained", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  const gap = studio.field("gap");
  await gap.fill("26");
  studio.write(external);
  await expect(page.getByRole("status")).toContainText(["changed on disk"]);
  await expect(page.locator(".source pre")).toContainText("gap={20}");
  await gap.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Source changed");
  expect(studio.read()).toBe(external);
  await expect(gap).toHaveValue("20");
  await expect(studio.node(0)).toHaveCSS("gap", "20px");
  await studio.button("Dismiss").click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("an external change cancels a drag in progress", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await studio.dragBy(studio.button("Resize right"), 30, 0);
  await expect(studio.node(0)).toHaveCSS("width", "450px");
  await studio.writeOutside(external);
  await expect(studio.node(0)).toHaveCSS("gap", "20px");
  await expect(studio.node(0)).toHaveCSS("width", "420px");
  await page.mouse.up();
  await expect(page.locator(".save-state")).toContainText("Saved to");
  expect(studio.read()).toBe(external);
});

test("the selection follows its element when lines are added above", async ({
  studio,
}) => {
  await studio.selectLayer(3);
  studio.write(
    profile.replace(
      '<Stack direction="row">',
      '<Text>New</Text><Stack direction="row">',
    ),
  );
  await expect(studio.layers()).toHaveCount(6);
  await expect(studio.layers().nth(4)).toHaveAttribute("aria-selected", "true");
  await expect(studio.layers().nth(4)).toContainText("Designer");
});

test("an edit goes through when somebody changed another layer meanwhile", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  const gap = studio.field("gap");
  await gap.fill("26");
  // The IDs of the layers below change as well.
  const outside = profile.replace(
    '<Stack direction="row">',
    '<Text>New</Text><Stack direction="row">',
  );
  await studio.writeOutside(outside);
  await expect(studio.layers()).toHaveCount(6);
  await expect(gap).toHaveValue("26");
  await gap.press("Enter");
  await studio.saved(outside.replace("gap={16}", "gap={26}"));
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("an edit goes through when somebody changed something else of its layer meanwhile", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  const gap = studio.field("gap");
  await gap.fill("26");
  const outside = profile.replace("padding={24}", "padding={12}");
  await studio.writeOutside(outside);
  await expect(gap).toHaveValue("26");
  await gap.press("Enter");
  await studio.saved(outside.replace("gap={16}", "gap={26}"));
  await expect(page.getByRole("alert")).toHaveCount(0);
});
