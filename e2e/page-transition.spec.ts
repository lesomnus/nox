import { expect, test } from "@playwright/test";

const story =
  "/iframe.html?id=components-pagetransition--state-navigation&viewMode=story";

test("only the page region moves, with reversed motion on back", async ({
  page,
}) => {
  await page.goto(story);
  const button = page.getByRole("button", { name: "Open Atlas" });
  await expect(button).toBeVisible();
  await page.evaluate(() => {
    document.addEventListener("animationstart", (event) => {
      if (!event.animationName.startsWith("nox-page-")) return;
      const style = getComputedStyle(
        document.documentElement,
        event.pseudoElement,
      );
      document.body.setAttribute(
        "data-" + event.animationName,
        [
          event.pseudoElement,
          style.animationDuration,
          style.animationTimingFunction,
          style.getPropertyValue("--nox-page-offset").trim(),
        ].join(" "),
      );
    });
  });
  for (const [action, title, offset] of [
    ["Open Atlas", "Atlas", "12px"],
    ["Back to projects", "Projects", "-12px"],
  ]) {
    await page.getByRole("button", { name: action }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.locator("body")).toHaveAttribute(
      "data-nox-page-enter",
      `::view-transition-new(nox-page-projects) 0.2s ease-out ${offset}`,
    );
    await expect(page.locator("body")).toHaveAttribute(
      "data-nox-page-leave",
      `::view-transition-old(nox-page-projects) 0.16s ease-in ${offset}`,
    );
    await expect(page.locator(":root:active-view-transition")).toHaveCount(0);
  }
});

for (const mode of ["reduced motion", "unsupported browser"]) {
  test(`updates without taking snapshots for ${mode}`, async ({ page }) => {
    if (mode === "reduced motion")
      await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(story);
    await expect(
      page.getByRole("button", { name: "Open Atlas" }),
    ).toBeVisible();
    await page.evaluate((unsupported) => {
      Object.defineProperty(document, "startViewTransition", {
        value: unsupported
          ? undefined
          : () => {
              throw new Error("Unexpected transition");
            },
      });
    }, mode === "unsupported browser");
    await page.getByRole("button", { name: "Open Atlas" }).click();
    await expect(page.getByRole("heading", { name: "Atlas" })).toBeVisible();
  });
}
