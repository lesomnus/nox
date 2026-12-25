import { loadavg } from "node:os";
import type { Page, TestInfo } from "@playwright/test";
import { expect, test, type Studio } from "./studio";

const card = (i: number) => `        <Box padding={8} background="surface">
          <Text>Card ${i}</Text>
        </Box>
`;
/** A Layer with something that can be put anywhere on it: four layers. */
const badge = `      <Layer width={320} height={120}>
        <LayerItem x={40} y={20}>
          <Box padding={4}>
            <Text>Badge</Text>
          </Box>
        </LayerItem>
      </Layer>
`;
/** 21 layers: a header, a paragraph, a grid of six cards and something in a Layer. */
const small = `import { Box, Grid, Layer, LayerItem, Stack, Text } from "@lesomnus/nox";

export default function Team() {
  return (
    <Stack width={440} gap={16} padding={24} background="surface">
${badge}      <Stack direction="row" gap={12}>
        <Text variant="muted">6 members</Text>
      </Stack>
      <Text>Everybody who works on this project.</Text>
      <Grid columns={2} gap="sm">
${[1, 2, 3, 4, 5, 6].map(card).join("")}      </Grid>
    </Stack>
  );
}
`;
/** 14 layers. */
const profile = `import { Box, Button, Divider, Stack, Text } from "@lesomnus/nox";

export default function Card() {
  return (
    <Stack width={420} gap={16} padding={24} background="surface">
      <Stack direction="row" align="center" gap={12}>
        <Text variant="title">Lin Park</Text>
        <Text variant="muted">Designer</Text>
        <Button type="button">Follow</Button>
      </Stack>
      <Text>Product designer working on typography and tools.</Text>
      <Divider />
      <Stack direction="row" gap={8}>
        <Text weight="strong">24</Text>
        <Text variant="muted">Projects</Text>
        <Text weight="strong">1,280</Text>
      </Stack>
      <Box padding={16}>
        <Text>Inside the box</Text>
      </Box>
    </Stack>
  );
}
`;
/** 681 layers: something in a Layer and 169 rows of four. */
const large = `import { Box, Layer, LayerItem, Stack, Text } from "@lesomnus/nox";

export default function Big() {
  return (
    <Stack width={440} gap={8} padding={16}>
${badge}${Array.from(
  { length: 169 },
  (_, i) => `      <Stack direction="row" gap={8}>
        <Text>Row ${i}</Text>
        <Box padding={4}>
          <Text variant="muted">Cell ${i}</Text>
        </Box>
      </Stack>
`,
).join("")}    </Stack>
  );
}
`;

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const worst = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length * 0.95)];

/** Tells what was measured, also when it is within the limit. */
function record(info: TestInfo, what: string, values: number[]) {
  const [load] = loadavg();
  const text = `median ${median(values).toFixed(0)} ms, 95% ${worst(values).toFixed(0)} ms, load ${load.toFixed(1)}`;
  info.annotations.push({ type: what, description: text });
  console.log(`${what}: ${text}`);
  return median(values);
}

/** Moves along a path and measures how long the page takes for each position, until it is drawn. */
async function follow(page: Page, path: { x: number; y: number }[]) {
  const times: number[] = [];
  for (const { x, y } of path) {
    const started = performance.now();
    await page.mouse.move(x, y);
    times.push(performance.now() - started);
  }
  // The first positions start the drag, which happens once.
  return times.slice(5);
}

/** Drags the right edge of a layer. */
async function resize(studio: Studio, page: Page, layer: number) {
  await studio.selectLayer(layer);
  const edge = await studio.center(studio.button("Resize right"));
  // The middle of the outer layer can be far below the window.
  edge.y = Math.min(edge.y, 500);
  await page.mouse.move(edge.x, edge.y);
  await page.mouse.down();
  const times = await follow(
    page,
    Array.from({ length: 45 }, (_, i) => ({ x: edge.x - i * 3, y: edge.y })),
  );
  await expect(page.locator(".save-state")).toContainText("Release to save");
  await page.mouse.up();
  await expect.poll(studio.read).toMatch(/<Stack .*width=\{[23]\d\d\}/);
  return times;
}

/** Drags an element down along its siblings and back up. */
async function reorder(studio: Studio, page: Page, from: string, to: string) {
  const text = (name: string) =>
    studio.screen().getByText(name, { exact: true });
  await studio.click(text(from), { modifiers: ["ControlOrMeta"] });
  await page.keyboard.press("Escape");
  const [start, end] = [
    await studio.center(text(from)),
    await studio.center(text(to)),
  ];
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  const steps = 60;
  const times = await follow(
    page,
    Array.from({ length: steps }, (_, i) => {
      // There and back again, along the edge of what is passed.
      const part = 1 - Math.abs((2 * i) / steps - 1);
      return { x: start.x - 6, y: start.y + (end.y - start.y) * part };
    }),
  );
  await expect(page.locator(".save-state")).toContainText("Release to save");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  return times;
}

/** Drags the element in the Layer in a circle. */
async function move(studio: Studio, page: Page) {
  const badge = studio.screen().getByText("Badge", { exact: true });
  await studio.click(badge, { modifiers: ["ControlOrMeta"] });
  // From the text to the Box and to the LayerItem.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const start = await studio.center(badge);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  const steps = 60;
  const times = await follow(
    page,
    Array.from({ length: steps }, (_, i) => {
      const angle = (2 * Math.PI * i) / steps;
      return {
        x: start.x + 40 * Math.sin(angle) + 5,
        y: start.y + 30 * (1 - Math.cos(angle)),
      };
    }),
  );
  await expect(page.locator(".save-state")).toContainText("Release to save");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  return times;
}

/** Drags the space between the children of the outer layer. */
async function space(studio: Studio, page: Page) {
  await studio.selectLayer(0);
  // In a long list only the gap at the pointer can be taken hold of.
  const first = await studio.box(studio.node(1));
  await page.mouse.move(first.x + 200, first.y + first.height + 4);
  const gap = await studio.center(studio.button("Gap 1"));
  await page.mouse.move(gap.x, gap.y);
  await page.mouse.down();
  const steps = 60;
  const times = await follow(
    page,
    Array.from({ length: steps }, (_, i) => ({
      x: gap.x,
      y: gap.y + 40 * (1 - Math.abs((2 * i) / steps - 1)),
    })),
  );
  await expect(page.locator(".save-state")).toContainText("Release to save");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  return times;
}

/** How long it takes from a click on the canvas until the clicked layer is outlined. */
async function selects(studio: Studio, page: Page) {
  const times: number[] = [];
  for (let i = 1; i <= 12; i++) {
    const text = studio.screen().getByText(`Row ${i % 8}`, { exact: true });
    const { x, y } = await studio.center(text);
    await page.keyboard.down("ControlOrMeta");
    await page.mouse.move(x, y);
    const took = page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const row = () =>
            document.querySelector('[role="treeitem"][aria-selected="true"]');
          let before: Element | null;
          let started = 0;
          const look = () => {
            const now = row();
            if (now && now !== before) resolve(performance.now() - started);
            else requestAnimationFrame(look);
          };
          const begin = () => {
            before = row();
            started = performance.now();
            requestAnimationFrame(look);
          };
          addEventListener("pointerdown", begin, { capture: true, once: true });
        }),
    );
    await page.mouse.click(x, y);
    times.push(await took);
    await page.keyboard.up("ControlOrMeta");
  }
  return times.slice(2);
}

/** How long Studio takes from Enter in a field until it is idle and shows the new version. */
async function edits(studio: Studio, page: Page) {
  await studio.selectLayer(0);
  const gap = studio.field("gap");
  const times: number[] = [];
  for (let i = 0; i < 12; i++) {
    const value = String(40 + i);
    await gap.fill(value);
    const started = performance.now();
    await gap.press("Enter");
    // Asked from inside the page, because asking from outside waits longer and longer.
    await page.waitForFunction((value) => {
      const state = document.querySelector(".save-state")!;
      const input = document.querySelector<HTMLInputElement>(
        '[role="spinbutton"][aria-label="gap"]',
      );
      return (
        input?.value === value &&
        input.dataset.idle === "true" &&
        !state.hasAttribute("data-behind") &&
        state.textContent!.startsWith("Saved to")
      );
    }, value);
    times.push(performance.now() - started);
    expect(studio.read()).toContain(`gap={${value}}`);
    await page.waitForTimeout(300);
  }
  // The first ones also load code.
  return times.slice(2);
}

/** Moves the pointer where nothing is to do, which tells how busy the machine is. */
async function idle(page: Page) {
  const box = (await page.locator(".viewport").boundingBox())!;
  const y = box.y + box.height - 30;
  return follow(
    page,
    Array.from({ length: 45 }, (_, i) => ({ x: box.x + 30 + i, y })),
  );
}

/**
 * What is aimed at is one frame for a move, or two on the large screen, and 250 or 800 ms for an
 * edit. A move is answered with the next frame, so it cannot take less than 16.7 ms here. Other
 * work can run on the same machine, so the limits are what a move without a drag takes, a few
 * times over. One in twenty moves may take twice as long as that.
 */
function limits(info: TestInfo, page: string, still: number[], times: number) {
  const usual = Math.max(17, record(info, `${page}, no drag`, still));
  const most = 15 + times * usual;
  return (what: string, values: number[]) => {
    const middle = record(info, `${page}, ${what}`, values);
    expect.soft(middle, `median of ${what}`).toBeLessThan(most);
    const slow = Math.max(2 * most, 2 * worst(still));
    expect.soft(worst(values), `95% of ${what}`).toBeLessThan(slow);
  };
}
test.describe("21 layers", () => {
  test.use({ source: small });
  test.describe.configure({ timeout: 90_000 });
  test("a drag keeps up with the pointer", async ({ studio, page }, info) => {
    await expect(studio.layers()).toHaveCount(21);
    const check = limits(info, "21 layers", await idle(page), 2.5);
    check("resize", await resize(studio, page, 0));
    check("reorder", await reorder(studio, page, "Card 1", "Card 5"));
    check("move", await move(studio, page));
    check("spacing", await space(studio, page));
  });
});

test.describe("681 layers", () => {
  test.use({ source: large });
  test.describe.configure({ timeout: 240_000 });
  test("a drag keeps up with the pointer", async ({ studio, page }, info) => {
    const check = limits(info, "681 layers", await idle(page), 4);
    check("resize", await resize(studio, page, 5));
    check("resize all", await resize(studio, page, 0));
    check("reorder", await reorder(studio, page, "Row 1", "Row 9"));
    check("move", await move(studio, page));
    check("spacing", await space(studio, page));
  });
  test("a click selects soon", async ({ studio, page }, info) => {
    const times = await selects(studio, page);
    expect.soft(record(info, "681 layers, select", times)).toBeLessThan(1000);
  });
  test("an edit is done soon", async ({ studio, page }, info) => {
    const times = await edits(studio, page);
    expect.soft(record(info, "681 layers, edit", times)).toBeLessThan(1600);
  });
});

test.describe("14 layers", () => {
  test.use({ source: profile });
  test("an edit is done soon", async ({ studio, page }, info) => {
    const times = await edits(studio, page);
    expect.soft(record(info, "14 layers, edit", times)).toBeLessThan(600);
  });
});
