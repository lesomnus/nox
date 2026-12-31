import { expect, test, type Browser, type CDPSession } from "@playwright/test";

/**
 * What effects cost where the processor draws the page, as in this browser. Each
 * case is next to the same page in plain HTML, so a busy machine slows down both.
 * Processor time is for all processes of the browser, the one that draws included.
 */
test.describe.configure({ timeout: 120_000 });

type Cost = { cpu: number; frames: number; late: number; layouts: number };
type Entry = { name: string; ts: number };

const cpuOf = async (cdp: CDPSession) =>
  (await cdp.send("SystemInfo.getProcessInfo")).processInfo.reduce(
    (sum, { cpuTime }) => sum + cpuTime * 1000,
    0,
  );

/** Press the first button of the story, and watch for as long as an effect takes and a second more. */
async function press(
  browser: Browser,
  baseURL: string,
  story: string,
  effects: string,
): Promise<Cost> {
  const cdp = await browser.newBrowserCDPSession();
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 720 },
  });
  try {
    const page = await context.newPage();
    await page.goto(
      `/iframe.html?id=tests-effects-cost--${story}&viewMode=story&globals=effects:${effects}`,
    );
    const button = page.locator("#storybook-root button").first();
    await button.hover();
    if (effects === "auto")
      await expect(page.locator("html")).toHaveAttribute(
        "data-nox-effects",
        "reduced",
      );
    await page.waitForTimeout(800);
    const metrics = await context.newCDPSession(page);
    await metrics.send("Performance.enable");
    const layouts = async () =>
      (await metrics.send("Performance.getMetrics")).metrics.find(
        ({ name }) => name === "LayoutCount",
      )!.value;
    const drawn: number[] = [];
    cdp.on("Tracing.dataCollected", ({ value }) => {
      for (const { name, ts } of value as unknown as Entry[])
        if (name === "DrawFrame") drawn.push(ts);
    });
    await cdp.send("Tracing.start", {
      traceConfig: {
        includedCategories: ["disabled-by-default-devtools.timeline.frame"],
      },
    });
    const before = [await cpuOf(cdp), await layouts()];
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(2600);
    const after = [await cpuOf(cdp), await layouts()];
    const ended = new Promise((done) =>
      cdp.once("Tracing.tracingComplete", done),
    );
    await cdp.send("Tracing.end");
    await ended;
    const start = Math.min(...drawn);
    return {
      cpu: after[0] - before[0],
      layouts: after[1] - before[1],
      frames: drawn.length,
      late: drawn.filter((ts) => ts - start > 1_600_000).length,
    };
  } finally {
    await context.close();
    await cdp.detach();
  }
}

/** The lowest of three, because everything that disturbs a run only adds to it. */
async function measure(
  browser: Browser,
  baseURL: string,
  story: string,
  effects = "auto",
) {
  const runs: Cost[] = [];
  for (let run = 0; run < 3; run++)
    runs.push(await press(browser, baseURL, story, effects));
  const least = (key: keyof Cost) => Math.min(...runs.map((run) => run[key]));
  const cost = {
    cpu: Math.round(least("cpu")),
    frames: least("frames"),
    late: least("late"),
    layouts: least("layouts"),
  };
  test.info().annotations.push({
    type: `${story}, ${effects}`,
    description: JSON.stringify(cost),
  });
  return cost;
}

test("a dialog costs about as much as a plain one without a graphics card", async ({
  browser,
  baseURL,
}) => {
  const plain = await measure(browser, baseURL!, "plain-dialog");
  const nox = await measure(browser, baseURL!, "nox-dialog");
  // The time has steps of 10ms, for each process.
  expect(nox.cpu).toBeLessThanOrEqual(plain.cpu * 1.5 + 40);
  expect(nox.frames).toBeLessThanOrEqual(6);
  expect(nox.layouts).toBeLessThanOrEqual(5);
  expect(nox.late).toBe(0);
});

test("a press costs less than 50ms without a graphics card", async ({
  browser,
  baseURL,
}) => {
  const plain = await measure(browser, baseURL!, "plain-press");
  const nox = await measure(browser, baseURL!, "nox-press");
  expect(nox.cpu).toBeLessThanOrEqual(plain.cpu + 50);
  expect(nox.frames).toBeLessThanOrEqual(12);
  expect(nox.late).toBe(0);
});

test("a table of 200 rows is laid out and drawn once", async ({
  browser,
  baseURL,
}) => {
  const nox = await measure(browser, baseURL!, "nox-table");
  expect(nox.layouts).toBeLessThanOrEqual(4);
  expect(nox.frames).toBeLessThanOrEqual(5);
  expect(nox.late).toBe(0);
});

test("nothing is drawn after an effect, also with all effects", async ({
  browser,
  baseURL,
}) => {
  for (const story of ["nox-press", "nox-dialog", "nox-table"])
    expect((await measure(browser, baseURL!, story, "full")).late, story).toBe(
      0,
    );
});

test("all ink comes from one WebGL context, and stops behind a dialog", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const counts = Object.assign(window, { contexts: 0, draws: 0 });
    const get = HTMLCanvasElement.prototype.getContext as (
      ...args: unknown[]
    ) => unknown;
    const known = new WeakSet<HTMLCanvasElement>();
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      if (String(args[0]).startsWith("webgl") && !known.has(this)) {
        known.add(this);
        counts.contexts++;
      }
      return get.apply(this, args);
    } as never;
    const draw = WebGL2RenderingContext.prototype.drawArrays;
    WebGL2RenderingContext.prototype.drawArrays = function (...args) {
      counts.draws++;
      return draw.apply(this, args);
    };
  });
  const counts = () =>
    page.evaluate(() => {
      const { contexts, draws } = window as unknown as {
        contexts: number;
        draws: number;
      };
      return { contexts, draws };
    });
  await page.goto(
    "/iframe.html?id=tests-effects-cost--nox-press&viewMode=story&globals=effects:full",
  );
  const ink = page.locator("canvas[data-ink-sparkle]");
  const button = page.getByRole("button", { name: "Press" });
  await expect(ink).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect((await counts()).contexts).toBe(1);
  for (let press = 0; press < 4; press++) await button.click();
  await expect(ink.first()).toHaveAttribute("data-renderer", "webgl2");
  await expect(ink).toHaveCount(0);
  expect((await counts()).contexts).toBe(1);

  await page.goto(
    "/iframe.html?id=tests-effects-cost--nox-dialog&viewMode=story&globals=effects:full",
  );
  await page.getByRole("button", { name: "Open" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(ink).toHaveCount(0);
  const { draws } = await counts();
  await page.waitForTimeout(600);
  expect((await counts()).draws).toBe(draws);
});

test("an app chooses the effects, and the blur and the ink follow", async ({
  page,
}) => {
  const open = async (effects: string) => {
    await page.goto(
      `/iframe.html?id=tests-effects-cost--nox-dialog&viewMode=story&globals=effects:${effects}`,
    );
    const button = page.getByRole("button", { name: "Open" });
    await button.hover();
    await page.waitForTimeout(1500);
    await page.mouse.down();
    const ink = await page.locator("canvas[data-ink-sparkle]").count();
    await page.mouse.up();
    const surface = page.locator("dialog > div");
    await expect(surface).toBeVisible();
    return {
      ink,
      blur: await surface.evaluate(
        (node) => getComputedStyle(node).backdropFilter,
      ),
    };
  };
  expect(await open("full")).toEqual({ ink: 1, blur: "blur(24px)" });
  expect(await open("reduced")).toEqual({ ink: 0, blur: "none" });
  expect(await open("off")).toEqual({ ink: 0, blur: "none" });
  await expect(page.locator("html")).toHaveAttribute("data-nox-effects", "off");
});

test("the first press waits for no graphics card", async ({ page }) => {
  await page.addInitScript(() => {
    // Nobody is idle, as on a page that has just started.
    Object.defineProperty(window, "requestIdleCallback", {
      value: () => 0,
    });
    const log = Object.assign(window, { contexts: 0 });
    const get = HTMLCanvasElement.prototype.getContext as (
      ...args: unknown[]
    ) => unknown;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      if (String(args[0]).startsWith("webgl")) log.contexts++;
      return get.apply(this, args);
    } as never;
  });
  await page.goto(
    "/iframe.html?id=tests-effects-cost--nox-press&viewMode=story&globals=effects:full",
  );
  const button = page.getByRole("button", { name: "Press" });
  await button.hover();
  await page.mouse.down();
  await expect(page.locator("canvas[data-ink-sparkle]")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => (window as unknown as { contexts: number }).contexts,
    ),
  ).toBe(0);
  await page.mouse.up();
});
