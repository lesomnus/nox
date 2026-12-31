import { copyFileSync, rmSync } from "node:fs";
import { expect, profile, test } from "./studio";

const copy = "apps/studio/.screen-other.tsx";
// A file that cannot be opened is refused.
test.use({ logs: /400 .*__nox\/screens/ });
test.afterEach(() => rmSync(copy, { force: true }));

test("a file is found by parts of its name and opened with the keyboard", async ({
  studio,
  page,
}) => {
  const find = page.getByRole("combobox", { name: "Find a file" });
  const files = page.getByRole("listbox", { name: "Files" });
  const first = files.getByRole("option").first();
  await page.keyboard.press("Control+o");
  await expect(find).toBeFocused();
  // In sight above the files, but Enter takes a file.
  await expect(first).toHaveAccessibleName("New screen…");
  await expect(first).toHaveAttribute("aria-selected", "false");
  await expect(files.getByRole("option").nth(1)).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    files.getByRole("option", { name: "gallery.tsx" }),
  ).toBeVisible();

  // Letters may be scattered, and the arrows go through what is left.
  await find.fill("fixt glry");
  await expect(first).toHaveAccessibleName("gallery.tsx");
  await expect(first).toContainText("apps/studio/fixtures/");
  await find.fill("fixtures");
  await expect(first).toHaveAttribute("aria-selected", "true");
  await find.press("ArrowDown");
  await expect(first).toHaveAttribute("aria-selected", "false");
  await find.press("ArrowUp");

  await find.fill("gallery");
  await find.press("Enter");
  await expect(page.locator(".save-state")).toContainText("gallery.tsx", {
    timeout: 20000,
  });
  // The one before is offered first, even though it is a hidden file.
  await page.keyboard.press("Control+o");
  const recent = files.getByRole("option").nth(1);
  await expect(recent).toHaveAccessibleName("profile.tsx");
  await expect(recent).toHaveAttribute("data-group", "Recent files");
  await page.keyboard.press("Escape");
  await expect(files).toBeHidden();
  expect(studio.read()).toBe(profile);
});

test("screens come before other files, and New screen opens its dialog", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await page.keyboard.press("Control+o");
  const files = page.getByRole("listbox", { name: "Files" });
  await expect(files.locator('[data-group="Screens"]')).toHaveCount(1);
  const groups = await files
    .locator("[data-group]")
    .evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.group));
  // The addresses of the app come after both.
  expect(groups.filter((g) => g !== "Pages of the app").slice(-2)).toEqual([
    "Screens",
    "Other files",
  ]);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "New screen" })).toBeVisible();
});

test("only files that can be opened are offered, and the others say why", async ({
  studio,
  page,
}) => {
  const find = page.getByRole("combobox", { name: "Find a file" });
  const files = page.getByRole("listbox", { name: "Files" });
  const dialog = page.getByRole("dialog", { name: "Open file" });
  await page.keyboard.press("Control+o");
  await expect(
    files.getByRole("option", { name: "gallery.tsx" }),
  ).toBeVisible();

  // Studio's own sources and what others install or build.
  for (const own of ["inspector", "node_modules", "storybook-static"]) {
    await find.fill(own);
    await expect(files.getByRole("option")).toHaveCount(0);
    await expect(files).toContainText("No file matches.");
  }

  // A file without a screen is there, but it cannot be opened.
  await find.fill("examples/consumer/main.tsx");
  const part = files.getByRole("option", { name: "main.tsx" }).first();
  await expect(part).toHaveAttribute("aria-disabled", "true");
  await expect(part).toContainText("exports no component");
  await find.press("Enter");
  await expect(find).toHaveAttribute("aria-invalid", "true");
  await expect(dialog).toContainText("It exports no component.");

  // Any path can be typed. The server decides.
  for (const [path, reason] of [
    ["../secret.tsx", "outside the workspace"],
    ["package.json", "Only TSX and CSS files"],
    ["nowhere.tsx", "does not exist"],
    ["apps/studio/src/app.tsx", "part of Nox Studio itself"],
    ["node_modules/x.tsx", ""],
  ]) {
    await find.fill(path);
    await expect(find).not.toHaveAttribute("aria-invalid", "true");
    await find.press("Enter");
    await expect(find).toHaveAttribute("aria-invalid", "true");
    await expect(dialog).toContainText(reason);
  }
  copyFileSync("apps/studio/fixtures/gallery.tsx", copy);
  await find.fill(copy);
  await find.press("Enter");
  await expect(page.locator(".save-state")).toContainText(".screen-other", {
    timeout: 20000,
  });
  expect(studio.read()).toBe(profile);
});
