import type { Page } from "@playwright/test";
import { expect, test, type Studio } from "./studio";

const card = (name: string, extra = "") => `      <Box padding={8}${extra}>
        <Text>${name}</Text>
      </Box>
`;
test.use({
  source: `import { Box, Layer, LayerItem, Stack, Text } from "@lesomnus/nox";

export default function Team() {
  return (
    <Stack width={440} gap={16} padding={24} background="surface">
      <Layer width={320} height={120}>
        <LayerItem x={40} y={20}>
          <Text>Badge</Text>
        </LayerItem>
      </Layer>
${card("One")}${card("Two is taller", " height={70}")}${card("Three", ' width="60%"')}    </Stack>
  );
}
`,
});

/** Keeps drafts from the server until `letGo`, so that only the page itself shows the drag. */
async function holdDrafts(page: Page) {
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route("**/__nox/server/v1/rpc", async (route) => {
    if (route.request().postData()?.includes('"task.batch"')) await held;
    await route.continue();
  });
  return letGo;
}

/** Everything about the elements that a drag could change. `without` leaves one layer out. */
const look = (studio: Studio, without?: string) =>
  studio
    .screen()
    .locator("body")
    .evaluate((body, without) => {
      const round = (n: number) => Math.round(n * 10) / 10;
      return [...body.querySelectorAll("[data-nox-node]")]
        .filter((node) => !without || !node.closest(without))
        .map((node) => {
          const { x, y, width, height } = node.getBoundingClientRect();
          const id = node.getAttribute("data-nox-node");
          return [id, ...[x, y, width, height].map(round)].join(" ");
        })
        .sort();
    }, without);
const markup = (studio: Studio) =>
  studio
    .screen()
    .locator("#root")
    .evaluate((root) => root.innerHTML);

const text = (studio: Studio, name: string) =>
  studio.screen().getByText(name, { exact: true });

type Point = { x: number; y: number };
type Drag = { from(studio: Studio): Promise<Point>; by: [number, number] };
const handle = (name: string) => async (studio: Studio) => {
  await studio.selectLayer(0);
  return studio.center(studio.button(name));
};
const drags: Record<string, Drag> = {
  "a size": { from: handle("Resize right"), by: [-90, 0] },
  "a gap": { from: handle("Gap 1"), by: [0, 21] },
  "a padding": { from: handle("Padding left"), by: [19, 0] },
  "an offset": {
    async from(studio) {
      const badge = text(studio, "Badge");
      await studio.click(badge, { modifiers: ["ControlOrMeta"] });
      await studio.page.keyboard.press("Escape");
      return studio.center(badge);
    },
    by: [47, 31],
  },
};
/** Takes hold of something and moves it, without letting go. */
async function pull(studio: Studio, { from, by: [dx, dy] }: Drag) {
  const { mouse } = studio.page;
  const { x, y } = await from(studio);
  await mouse.move(x, y);
  await mouse.down();
  await mouse.move(x + dx, y + dy, { steps: 6 });
}

for (const [name, drag] of Object.entries(drags))
  test(`${name} is saved as it was drawn`, async ({ studio, page }) => {
    const source = studio.read();
    const before = await look(studio);
    const letGo = await holdDrafts(page);
    await pull(studio, drag);
    await expect.poll(() => look(studio)).not.toEqual(before);
    // The last position is drawn when the page had time for it.
    await page.waitForTimeout(400);
    const drawn = await look(studio);
    await page.mouse.up();
    letGo();
    await expect.poll(studio.read).not.toBe(source);
    await studio.saved(studio.read());
    // React shows the new version, and nothing of the drag is left on the elements.
    await expect.poll(() => look(studio)).toEqual(drawn);
    await expect.poll(() => markup(studio)).not.toContain("!important");
  });

const order: Drag = {
  async from(studio) {
    await studio.click(text(studio, "One"), { modifiers: ["ControlOrMeta"] });
    await studio.page.keyboard.press("Escape");
    return studio.center(text(studio, "One"));
  },
  by: [0, 110],
};
test("a place is saved as it was drawn", async ({ studio, page }) => {
  const source = studio.read();
  const letGo = await holdDrafts(page);
  await pull(studio, order);
  const slot = page.locator(".drop-slot");
  await expect(slot).toBeVisible();
  await page.waitForTimeout(400);
  const one = await text(studio, "One").evaluate(
    (node) =>
      `[data-nox-node="${node.parentElement!.closest("[data-nox-node]")!.getAttribute("data-nox-node")}"]`,
  );
  // Names of layers change with their places, so only the boxes are compared.
  const boxes = (all: string[]) =>
    all.map((line) => line.split(" ").slice(1).join(" ")).sort();
  const drawn = boxes(await look(studio, one));
  const place = await studio.box(slot);
  await page.mouse.up();
  letGo();
  await expect.poll(studio.read).not.toBe(source);
  await studio.saved(studio.read());
  const box = text(studio, "One").locator("xpath=..");
  await expect
    .poll(async () => {
      const { x, y, width, height } = await studio.box(box);
      return Math.max(
        Math.abs(x - place.x),
        Math.abs(y - place.y),
        Math.abs(width - place.width),
        Math.abs(height - place.height),
      );
    })
    .toBeLessThan(1.5);
  const all = boxes(await look(studio));
  for (const line of drawn) expect(all).toContain(line);
  expect(await markup(studio)).not.toContain("!important");
});

for (const [name, drag] of Object.entries({ ...drags, "a place": order }))
  test(`Escape takes back ${name} to the letter`, async ({ studio, page }) => {
    const source = studio.read();
    const before = await markup(studio);
    const letGo = await holdDrafts(page);
    await pull(studio, drag);
    await expect.poll(() => markup(studio)).not.toBe(before);
    await page.keyboard.press("Escape");
    await expect.poll(() => markup(studio)).toBe(before);
    await page.mouse.up();
    letGo();
    await expect(page.locator(".save-state:not([data-behind])")).toContainText(
      "Saved to",
    );
    expect(await markup(studio)).toBe(before);
    expect(studio.read()).toBe(source);
  });

for (const [name, drag] of Object.entries({ size: drags["a size"], order }))
  test(`a draft that comes after Escape does not bring back the ${name}`, async ({
    studio,
    page,
  }) => {
    await pull(studio, drag);
    // The draft is asked for, and gets to the screen when the drag is over.
    await page.waitForRequest((r) => !!r.postData()?.includes('"task.batch"'));
    // What every frame from now on shows, without repetitions.
    await studio
      .screen()
      .locator("#root")
      .evaluate((root) => {
        const seen: string[] = [];
        Object.assign(window, { seen });
        const look = () => {
          const nodes = [...root.querySelectorAll("[data-nox-node]")];
          const widths = root.firstElementChild!.getBoundingClientRect().width;
          const lifted = root.querySelector('[style*="translate"]');
          const all = nodes.map((n) => Math.round(n.getBoundingClientRect().y));
          const order = root.textContent;
          const now = JSON.stringify([!!lifted, widths, order, all]);
          if (seen.at(-1) !== now) seen.push(now);
        };
        // Sizes are told about after the scripts of a frame and right before it is painted. Earlier
        // the page may not be done with a version.
        const clock = document.createElement("div");
        clock.style.cssText = "position:fixed;height:0";
        document.documentElement.append(clock);
        new ResizeObserver(look).observe(clock);
        let frames = 0;
        const next = () => {
          clock.style.width = `${++frames % 2}px`;
          requestAnimationFrame(next);
        };
        next();
      });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await page.waitForTimeout(1500);
    const seen = await studio
      .screen()
      .locator("#root")
      .evaluate(() => (window as unknown as { seen: string[] }).seen);
    // Once the screen is what it was before, it stays that way.
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.indexOf(seen.at(-1)!), seen.join("\n")).toBe(seen.length - 1);
  });
