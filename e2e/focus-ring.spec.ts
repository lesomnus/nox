import { expect, test } from "@playwright/test";

test("focus expands the stroke and halo without changing their colors", async ({
  page,
}) => {
  await page.goto("/iframe.html?id=components-button--outline&viewMode=story");
  const button = page.getByRole("button", { name: "Cancel" });
  const unfocused = await button.evaluate(
    (node) => getComputedStyle(node).boxShadow,
  );
  const samples = await button.evaluate(async (node) => {
    (node as HTMLButtonElement).focus();
    void getComputedStyle(node).boxShadow;
    const transition = node
      .getAnimations()
      .find(
        (animation): animation is CSSTransition =>
          animation instanceof CSSTransition &&
          animation.transitionProperty === "--nox-focus-extent",
      );
    if (!transition) throw new Error("Missing focus ring transition");
    transition.pause();
    await transition.ready;
    const samples = [15, 90, 150].map((time) => {
      transition.currentTime = time;
      const shadow = getComputedStyle(node).boxShadow;
      return {
        shadow,
        colors: shadow.match(/(?:rgba?|color)\([^)]*\)/g),
        extent: parseFloat(
          getComputedStyle(node).getPropertyValue("--nox-focus-extent"),
        ),
      };
    });
    transition.play();
    return samples;
  });
  const [inner, outer, complete] = samples;
  expect(inner.extent).toBeGreaterThan(0);
  expect(inner.extent).toBeLessThan(1);
  expect(outer.extent).toBeGreaterThan(1);
  expect(outer.extent).toBeLessThan(3);
  expect(complete.extent).toBe(3);
  expect(inner.colors).toEqual(complete.colors);
  expect(outer.colors).toEqual(complete.colors);
  expect(complete.shadow).toMatch(
    /0px 0px 0px 1px, .*0px 0px 0px 3px, .*1px inset/,
  );
  await button.blur();
  await expect(button).toHaveCSS("box-shadow", unfocused);
});

test("reduced motion keeps the full ring and forced colors uses the system outline", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/iframe.html?id=components-button--outline&viewMode=story");
  const button = page.getByRole("button", { name: "Cancel" });
  await button.focus();
  await expect(button).toBeFocused();
  await expect(button).toHaveCSS("transition-duration", "0s, 0s");
  await expect(button).toHaveCSS(
    "box-shadow",
    /0px 0px 0px 1px, .*0px 0px 0px 3px/,
  );
  await page.emulateMedia({ forcedColors: "active" });
  await expect(button).toHaveCSS("outline-style", "solid");
  await expect(button).toHaveCSS("outline-width", "2px");
});
