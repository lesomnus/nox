import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createServer, type ViteDevServer } from "vite";

const screens = {
  profile: "profile-card",
  "search-list": "search-and-list",
  detail: "detail-with-form",
  settings: "settings-page",
  gallery: "gallery-card",
};
const widths = [320, 480, 960];

async function openStory(
  page: Page,
  screen: keyof typeof screens,
  width = 960,
) {
  await page.goto(
    `/iframe.html?id=screens-examples--${screens[screen]}&viewMode=story&args=width:${width}`,
  );
  await page.locator("[data-frame] > *").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}
const setWidth = (page: Page, width: number) =>
  page.locator("[data-frame]").evaluate((node, width) => {
    (node as HTMLElement).style.width = `${width}px`;
  }, width);

/** Position and size of every element, relative to the frame. */
const geometry = (page: Page) =>
  page.locator("[data-frame]").evaluate(async (frame) => {
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
    const origin = frame.getBoundingClientRect();
    return [...frame.querySelectorAll("*")]
      .filter((node) => !node.closest("svg, canvas"))
      .map((node) => {
        const r = node.getBoundingClientRect();
        return [r.x - origin.x, r.y - origin.y, r.width, r.height]
          .map((value) => value.toFixed(1))
          .join(" ");
      });
  });

test.describe("standalone app", () => {
  let server: ViteDevServer;
  let url: string;
  test.beforeAll(async () => {
    // The consumer is an ordinary app. It has no Studio or catalog dependency.
    server = await createServer({
      configFile: resolve("examples/consumer/vite.config.ts"),
      mode: "source",
      logLevel: "error",
      server: { host: "127.0.0.1", port: 0 },
    });
    await server.listen();
    const address = server.httpServer!.address();
    if (!address || typeof address === "string") throw new Error("No port");
    url = `http://127.0.0.1:${address.port}/screens.html`;
  });
  test.afterAll(() => server.close());

  for (const screen of Object.keys(screens) as (keyof typeof screens)[])
    test(`${screen} has the same layout as its story`, async ({ page }) => {
      await page.setViewportSize({ width: 1100, height: 800 });
      const expected: string[][] = [];
      await openStory(page, screen);
      for (const width of widths) {
        await setWidth(page, width);
        expected.push(await geometry(page));
      }
      await page.goto(`${url}?screen=${screen}`);
      await page.locator("[data-frame] > *").first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      for (const [index, width] of widths.entries()) {
        await setWidth(page, width);
        await expect
          .poll(() => geometry(page), { message: `${width}px` })
          .toEqual(expected[index]);
      }
      expect(expected[0].length).toBeGreaterThan(10);
    });
});

for (const screen of Object.keys(screens) as (keyof typeof screens)[])
  test(`${screen} has no unintended horizontal overflow`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await openStory(page, screen);
    for (const width of widths) {
      await setWidth(page, width);
      const wide = await page.locator("[data-frame]").evaluate((frame) =>
        [frame, ...frame.querySelectorAll<HTMLElement>("*")]
          .filter((node) => {
            const { overflowX, textOverflow } = getComputedStyle(node);
            // The table scrolls sideways by design and ellipses clip text.
            return (
              overflowX !== "visible" &&
              textOverflow !== "ellipsis" &&
              // The rail hangs outside. Its viewport holds the content.
              node.dataset.scrollArea !== "root" &&
              !node.closest("[data-table-section], button, input") &&
              node.scrollWidth > node.clientWidth + 1
            );
          })
          .map((node) => node.outerHTML.slice(0, 120)),
      );
      expect(wide, `${width}px`).toEqual([]);
      const outside = await page.locator("[data-frame]").evaluate((frame) => {
        const { right } = frame.getBoundingClientRect();
        return [...frame.querySelectorAll("*")]
          .filter(
            (node) =>
              // The rail of a ScrollArea is 8px outside by default.
              !node.closest(
                '[data-table-section], [data-scroll-area="rail"]',
              ) && node.getBoundingClientRect().right > right + 0.5,
          )
          .map((node) => node.outerHTML.slice(0, 120));
      });
      expect(outside, `${width}px`).toEqual([]);
    }
  });

test("search and filters update the list and events reach the app", async ({
  page,
}) => {
  await openStory(page, "search-list");
  const rows = page.getByRole("link");
  await expect(rows).toHaveCount(5);
  await page.getByRole("searchbox", { name: "Search projects" }).fill("a");
  await page.getByRole("radio", { name: "Archived" }).check();
  await expect(page.getByRole("status").first()).toHaveText("0 projects");
  await expect(page.getByText("No matching projects")).toBeVisible();
  await page.getByRole("radio", { name: "All" }).check();
  await page.getByRole("searchbox").fill("");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(rows).toHaveCount(6);
});

test("form values and keyboard order survive a column switch", async ({
  page,
}) => {
  await openStory(page, "detail");
  const name = page.getByLabel("Display name");
  await name.fill("Noor Aziz");
  await setWidth(page, 320);
  const locale = page.getByLabel("Locale");
  await expect
    .poll(async () => (await locale.boundingBox())!.y)
    .toBeGreaterThan((await name.boundingBox())!.y + 20);
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Noor Aziz");
  await page.keyboard.press("Tab");
  await expect(locale).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Bio")).toBeFocused();
  await page.getByRole("button", { name: "Save" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Saved Noor Aziz")).toBeVisible();
});
