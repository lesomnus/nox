import { expect, profile, test } from "./studio";

test.describe.configure({ timeout: 90_000 });

test("a layer is named with a double click or F2, and loses its name again", async ({
  studio,
  page,
}) => {
  const name = page.getByRole("textbox", { name: "Layer name" });
  const row = studio.layers().nth(1);
  await row.locator(".layer-name").dblclick();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("");
  await name.fill("  Name   row ");
  await name.press("Enter");
  const named = profile.replace(
    '<Stack direction="row">',
    '<Stack direction="row" data-nox-name="Name row">',
  );
  await studio.saved(named);
  await expect(row).toContainText("Name row");
  await expect(row).toHaveAttribute("title", /^Name row \(Stack\)/);
  await expect(studio.node(1)).toHaveAttribute("data-nox-name", "Name row");

  // The inspector and the path to a layer inside use it, but it is no property.
  const inspector = page.getByRole("region", { name: "Properties" });
  await expect(
    inspector.getByRole("heading", { name: "Name row" }),
  ).toBeVisible();
  await expect(inspector.locator(".field-label")).not.toContainText(["name"]);
  await studio.selectLayer(2);
  await expect(page.locator(".inspector-path")).toContainText("Name row");

  // F2 starts with the name there is. Escape keeps it, and the row has the focus again.
  await studio.selectLayer(1);
  await page.keyboard.press("F2");
  await expect(name).toHaveValue("Name row");
  await name.fill("Something else");
  await name.press("Escape");
  await expect(name).toHaveCount(0);
  await expect(row).toBeFocused();
  expect(studio.read()).toBe(named);

  // Keys that change layers elsewhere are only text here.
  await page.keyboard.press("F2");
  await name.press("Delete");
  await name.press("Enter");
  await studio.saved(profile);
  await expect(row).toContainText("Stack");
  await page.keyboard.press("Control+z");
  await studio.saved(named);
  await page.keyboard.press("Control+z");
  await studio.saved(profile);
});

test("leaving the field keeps the name, and the filter finds it", async ({
  studio,
  page,
}) => {
  await studio.layers().nth(3).locator(".layer-name").dblclick();
  await page.getByRole("textbox", { name: "Layer name" }).fill('Job "title"');
  await studio.layers().nth(0).click();
  await studio.saved(
    profile.replace(
      "<Text>Designer",
      `<Text data-nox-name={"Job \\"title\\""}>Designer`,
    ),
  );
  await page.getByRole("searchbox", { name: "Search layers" }).fill("job");
  await expect(studio.layers()).toHaveCount(2);
  await expect(studio.layers().nth(1)).toContainText('Job "title"');
});
