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

test("the shortcuts of Design work after the app had the focus in a dialog", async ({
  studio,
  page,
}) => {
  test.setTimeout(90_000);
  const files = [studio.read()];
  const changed = async () => {
    await expect.poll(studio.read).not.toBe(files.at(-1));
    const now = studio.read();
    await studio.saved(now);
    files.push(now);
  };
  for (const name of ["dialog", "button"]) {
    await studio.selectLayer(0);
    await page.keyboard.press("/");
    await page.keyboard.type(name);
    await page.keyboard.press("Enter");
    await changed();
  }
  await page.getByRole("combobox", { name: /On click/ }).click();
  await page
    .getByRole("option", { name: /dialog/i })
    .first()
    .click();
  await page.getByRole("button", { name: "Apply" }).click();
  await changed();
  await page.keyboard.press("Escape");
  await page.keyboard.press("p");
  const screen = studio.screen();
  await expect(async () => {
    await studio.click(screen.getByRole("button", { name: "Button" }).last());
    await expect(screen.getByRole("dialog")).toBeVisible({ timeout: 2000 });
  }).toPass();
  await page.keyboard.press("Control+e");
  await expect(page.locator(".viewport")).toHaveAttribute(
    "data-mode",
    "design",
  );
  for (const before of files.slice(0, -1).reverse()) {
    await page.keyboard.press("Control+z");
    await studio.saved(before);
  }
  await page.keyboard.press("Control+Shift+z");
  await studio.saved(files[1]);
  await expect(page.locator(".viewport")).toBeFocused();
});
