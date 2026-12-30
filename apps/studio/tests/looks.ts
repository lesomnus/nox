import type { Page } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { expect, test, type Studio } from "./studio";

/** Every element of the screen with all its computed styles, and those before and after it. */
export const looksOf = (studio: Studio) =>
  studio
    .screen()
    .locator("html")
    .evaluate((html) => {
      const looks = [html, ...html.ownerDocument.body.querySelectorAll("*")]
        .filter((node) => !node.matches("script, style"))
        .flatMap((node) =>
          [undefined, "::before", "::after"].flatMap((part) => {
            const style = getComputedStyle(node, part);
            if (part && style.content === "none") return [];
            const values = [...style].map(
              (name) => `${name}: ${style.getPropertyValue(name)}`,
            );
            return [`${node.tagName}${part ?? ""} ${values.join("; ")}`];
          }),
        );
      return { looks, text: html.ownerDocument.body.innerText };
    });
const picture = (page: Page) =>
  page.locator('.art[data-active="true"]').screenshot({
    // What Studio says at the bottom can be over a tall screen, and it marks what does not fit once
    // nothing has happened for a moment.
    style: ".studio-status, .layout-mark { visibility: hidden }",
  });

/** How much two pictures differ at most in any color of any pixel, from 0 to 255. */
const difference = (page: Page, pictures: readonly Buffer[]) =>
  page.evaluate(
    async (pictures) => {
      const [a, b] = await Promise.all(
        pictures.map(async (data) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const { width, height } = image;
          const canvas = new OffscreenCanvas(width, height);
          const context = canvas.getContext("2d")!;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, width, height);
        }),
      );
      if (a.width !== b.width || a.height !== b.height) return 255;
      return a.data.reduce(
        (most, value, i) => Math.max(most, Math.abs(value - b.data[i])),
        0,
      );
    },
    pictures.map((p) => p.toString("base64")),
  );

/** Compares the screen on the canvas with the same one in a page that loads anew. */
export async function expectFreshLooks(studio: Studio) {
  const { page } = studio;
  await studio.loaded();
  // An edit is drawn on top of the last version until the frame has the saved one.
  await expect(page.locator(".save-state[data-behind]")).toHaveCount(0);
  const switched = [await looksOf(studio), await picture(page)] as const;
  await page.reload();
  await studio.loaded();
  await expect.poll(() => looksOf(studio)).toEqual(switched[0]);
  // The browser rounds the edges of a page that is not at its own size, but nobody sees that.
  const [, before] = switched;
  let after = before;
  try {
    await expect
      .poll(async () => {
        after = await picture(page);
        return difference(page, [before, after]);
      })
      .toBeLessThan(8);
  } catch (error) {
    // The number does not tell what is different.
    writeFileSync(test.info().outputPath("switched.png"), before);
    writeFileSync(test.info().outputPath("fresh.png"), after);
    throw error;
  }
}
