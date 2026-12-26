import { expect, profile, test } from "./studio";

// React logs what the screen throws.
test.use({ logs: /Error: No name/ });
test("Preview uses the running app and Design protects it", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  const follow = studio
    .screen()
    .getByRole("button", { name: "Follow", includeHidden: true });
  const press = async () => {
    const { x, y } = await studio.center(follow);
    await page.mouse.click(x, y);
  };
  await press();
  await expect(follow).toHaveText("Follow");
  await page.keyboard.press("p");
  await expect(page.getByRole("radio", { name: "Preview" })).toBeChecked();
  await expect(studio.selection()).toHaveCount(0);
  await expect(page.locator(".spacing")).toHaveCount(0);
  await expect(page.locator(".save-state")).toContainText("running app");
  await press();
  await expect(follow).toHaveText("Following");
  // Single-letter shortcuts belong to the app while it has focus.
  await page.keyboard.press("v");
  await expect(page.getByRole("radio", { name: "Preview" })).toBeChecked();
  await page.keyboard.press("Control+e");
  await expect(page.getByRole("radio", { name: "Design" })).toBeChecked();
  // The app keeps its state between modes.
  await expect(follow).toHaveText("Following");
  expect(studio.read()).toBe(profile);
});

test("a screen that throws leaves Studio running", async ({ studio, page }) => {
  studio.write(
    profile.replace('const name="Lin Park";', 'throw new Error("No name");'),
  );
  const notice = page.locator(".problem-notice");
  await expect(notice).toContainText("No name");
  await expect(notice).toContainText("could not render");
  // What worked last stays visible.
  await expect(studio.screen().locator("body")).toContainText("Designer");
  studio.write(profile);
  await expect(notice).toHaveCount(0);
  await expect(
    studio.screen().getByText("Lin Park", { exact: true }),
  ).toBeVisible();
});
