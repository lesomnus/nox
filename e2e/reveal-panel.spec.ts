import { expect, test } from "@playwright/test";

const story = "/iframe.html?id=components-revealpanel--overview&viewMode=story";

test("a reveal panel surrounds its anchor without moving or remounting it", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(story);
  const trigger = page.getByRole("button", { name: "Release notes" });
  const anchor = page.locator('[data-reveal-panel="anchor"]');
  const frame = page.locator('[data-reveal-panel="frame"]');
  const glass = page.locator('[data-reveal-panel="glass"]');
  const content = page.locator('[data-reveal-panel="content"]');
  const sibling = page.getByText("Release history");
  const original = await trigger.boundingBox();
  const siblingBefore = await sibling.boundingBox();
  await trigger.evaluate((node) => node.setAttribute("data-original", ""));
  await trigger.click();

  await expect(content).toContainText("faster exports");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("data-original", "");
  expect(await trigger.boundingBox()).toEqual(original);
  expect(await sibling.boundingBox()).toEqual(siblingBefore);
  await expect(glass).toHaveCSS("backdrop-filter", "blur(24px)");
  await expect(glass).toHaveCSS("border-top-width", "0px");
  await expect(glass).toHaveCSS("animation-name", "none");
  await expect(content).toHaveCSS("animation-name", "none");

  const anchorBounds = (await anchor.boundingBox())!;
  const frameBounds = (await frame.boundingBox())!;
  expect(frameBounds.x).toBeLessThan(anchorBounds.x);
  expect(frameBounds.y).toBeLessThan(anchorBounds.y);
  expect((await content.boundingBox())!.y).toBe(
    anchorBounds.y + anchorBounds.height,
  );

  await anchor.evaluate((node) => {
    node.style.paddingBlockEnd = "15px";
  });
  expect((await anchor.boundingBox())!.height).toBe(anchorBounds.height + 15);
  await expect
    .poll(async () => {
      const anchorNow = (await anchor.boundingBox())!;
      return (
        (await content.boundingBox())!.y - (anchorNow.y + anchorNow.height)
      );
    })
    .toBe(0);

  await trigger.click();
  await expect(frame).toHaveCount(0);
  await expect(trigger).toHaveAttribute("data-original", "");
});

test("CSS controls concentric corners, including square panels, and the entrance holds the frame in place", async ({
  page,
}) => {
  await page.goto(story);
  await page.addStyleTag({
    content: `[data-reveal-panel="root"] {
      --ui-reveal-panel-inset: 4px;
      --ui-reveal-panel-radius: 14px;
      --ui-menu-reveal-duration: 10s;
    }`,
  });
  await page.getByRole("button", { name: "Release notes" }).click();
  const anchor = page.locator('[data-reveal-panel="anchor"]');
  const frame = page.locator('[data-reveal-panel="frame"]');
  const content = page.locator('[data-reveal-panel="content"]');
  const glass = page.locator('[data-reveal-panel="glass"]');
  await expect(frame).toHaveCSS("border-top-left-radius", "14px");
  await expect(anchor).toHaveCSS("border-top-left-radius", "10px");
  await expect(content).toHaveCSS("border-top-left-radius", "10px");
  await expect(glass).toHaveCSS("border-top-left-radius", "14px");

  const motion = await frame.evaluate((node) => {
    const animations = node.getAnimations({ subtree: true });
    const sample = (time: number) => {
      for (const animation of animations) {
        animation.pause();
        animation.currentTime = time;
      }
      return {
        frame: node.getBoundingClientRect().toJSON(),
        contentY: node
          .querySelector('[data-reveal-panel="content"]')!
          .getBoundingClientRect().y,
      };
    };
    return { count: animations.length, start: sample(0), finish: sample(7500) };
  });
  expect(motion.count).toBe(2);
  expect(motion.start.frame).toEqual(motion.finish.frame);
  expect(motion.start.contentY).toBeLessThan(motion.finish.contentY);

  await page.addStyleTag({
    content: '[data-reveal-panel="root"] { --ui-reveal-panel-radius: 0px; }',
  });
  await expect(frame).toHaveCSS("border-top-left-radius", "0px");
  await expect(anchor).toHaveCSS("border-top-left-radius", "0px");
  await expect(content).toHaveCSS("border-top-left-radius", "0px");
});
