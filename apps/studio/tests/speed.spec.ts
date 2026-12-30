import { loadavg } from "node:os";
import type { Page, TestInfo } from "@playwright/test";
import { eventDelay, expect, test, type Studio } from "./studio";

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
/** One layer, rows of four, and maybe something in a Layer. */
const listOf = (
  rows: number,
  first = "",
) => `import { Box, ${first && "Layer, LayerItem, "}Stack, Text } from "@lesomnus/nox";

export default function Big() {
  return (
    <Stack width={440} gap={8} padding={16}>
${first}${Array.from(
  { length: rows },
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

/** 681 layers. */
const large = listOf(169, badge);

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

/** How long it takes from a press on the canvas until Layers shows what was selected. */
async function selects(studio: Studio, page: Page) {
  const chosen = () =>
    page.locator('[role="treeitem"][aria-selected="true"]').first();
  const times: number[] = [];
  for (let i = 1; i <= 12; i++) {
    const text = studio.screen().getByText(`Row ${i % 8}`, { exact: true });
    const { x, y } = await studio.center(text);
    await page.keyboard.down("ControlOrMeta");
    await page.mouse.move(x, y);
    // Asked from inside the page, which has to listen before the press.
    await page.evaluate(() => {
      const now = () =>
        document.querySelector<HTMLElement>(
          '[role="treeitem"][aria-selected="true"]',
        )?.dataset.layer;
      const before = now();
      delete document.documentElement.dataset.took;
      const begin = () => {
        const started = performance.now();
        const look = () => {
          const { dataset } = document.documentElement;
          if (now() && now() !== before)
            dataset.took = String(performance.now() - started);
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      };
      addEventListener("pointerdown", begin, { capture: true, once: true });
    });
    await page.mouse.click(x, y);
    await page.keyboard.up("ControlOrMeta");
    await expect(chosen()).toContainText(`Row ${i % 8}`);
    const took = await page.locator("html").getAttribute("data-took");
    times.push(Number(took));
  }
  // The first ones also load code.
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
        '[role="spinbutton"][aria-label="Gap"]',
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

/**
 * How long it takes from the click on a choice in the inspector until the canvas shows it, and until
 * the file has it.
 */
async function choices(studio: Studio, page: Page) {
  await studio.selectLayer(2);
  const text = studio.screen().getByText("Row 0", { exact: true });
  const canvas: number[] = [];
  const file: number[] = [];
  const weights = { bold: "700", regular: "400" };
  for (let i = 0; i < 12; i++) {
    const [name, weight] = Object.entries(weights)[i % 2];
    await page.getByRole("combobox", { name: "Weight", exact: true }).click();
    const option = page.getByRole("option", { name, exact: true });
    await expect(option).toBeVisible();
    // Both clocks are asked from inside, because the way there takes as long as what is measured.
    const shown = text.evaluate(
      (node, weight) =>
        new Promise<number>((resolve) => {
          const look = () => {
            if (getComputedStyle(node).fontWeight === weight)
              resolve(performance.timeOrigin + performance.now());
            else requestAnimationFrame(look);
          };
          look();
        }),
      weight,
    );
    await page.evaluate(() => {
      const note = () => {
        const now = performance.timeOrigin + performance.now();
        document.documentElement.dataset.clicked = String(now);
      };
      addEventListener("click", note, { capture: true, once: true });
    });
    const before = studio.read();
    const written = (async () => {
      while (studio.read() === before)
        await new Promise((resolve) => setTimeout(resolve, 2));
      return performance.timeOrigin + performance.now();
    })();
    await option.click();
    const times = await Promise.all([shown, written]);
    const html = page.locator("html");
    const clicked = Number(await html.getAttribute("data-clicked"));
    canvas.push(times[0] - clicked);
    file.push(times[1] - clicked);
    await expect(page.locator(".save-state")).toHaveText(/^Saved to/);
    await page.waitForTimeout(500);
  }
  // The first ones also load code.
  return { canvas: canvas.slice(2), file: file.slice(2) };
}

/** The time between the frames that Studio and a screen draw while something is done. */
async function gapsDuring(page: Page, act: () => Promise<void>) {
  const screen = page
    .frames()
    .find((f) => f !== page.mainFrame() && f.url().includes("screen."))!;
  const both = [page.mainFrame(), screen];
  for (const frame of both)
    await frame.evaluate(() => {
      const gaps: number[] = [];
      let last = performance.now();
      const next = (now: number) => {
        gaps.push(now - last);
        last = now;
        if (!("stopped" in gaps)) requestAnimationFrame(next);
      };
      requestAnimationFrame(next);
      Object.assign(window, { gaps });
    });
  await act();
  const all = both.map((frame) =>
    frame.evaluate(() => {
      const { gaps } = window as unknown as { gaps: number[] };
      Object.assign(gaps, { stopped: true });
      return gaps.slice(1);
    }),
  );
  const [ours, theirs] = await Promise.all(all);
  return { Studio: ours, "the screen": theirs };
}
/** Types into the text of a layer and compares the frames with those of a page that rests. */
async function types(studio: Studio, page: Page, info: TestInfo, what: string) {
  await studio.selectLayer(2);
  const field = page.getByRole("textbox", { name: "Text", exact: true });
  await field.click();
  await page.keyboard.press("End");
  await page.waitForTimeout(2500);
  const rest = await gapsDuring(page, () => page.waitForTimeout(1500));
  const text = " and some more words";
  const typed = await gapsDuring(page, () =>
    page.keyboard.type(text, { delay: 80 }),
  );
  await expect(studio.node(2)).toHaveText(`Row 0${text}`);
  const mean = (gaps: number[]) =>
    gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  for (const [where, gaps] of Object.entries(typed)) {
    const still = rest[where as keyof typeof rest];
    record(info, `${what}, typing, ${where}`, gaps);
    const [each, most] = [mean(gaps), Math.max(...gaps)];
    console.log(
      `${(1000 / each).toFixed(0)} frames a second, at rest ${(1000 / mean(still)).toFixed(0)}, worst ${most.toFixed(0)} ms`,
    );
    // 17 ms is every frame. It was 140 ms, with some of 400, when each key measured the screen.
    expect.soft(each, `mean of ${where}`).toBeLessThan(6 + 1.4 * mean(still));
    expect
      .soft(most, `worst of ${where}`)
      .toBeLessThan(120 + Math.max(...still));
  }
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
 * times over, and a burst of other work gets another try. One in twenty moves may take three
 * times as long as that.
 */
function limits(info: TestInfo, page: string, still: number[], times: number) {
  const usual = Math.max(17, record(info, `${page}, no drag`, still));
  const most = 15 + times * usual;
  return (what: string, values: number[]) => {
    const middle = record(info, `${page}, ${what}`, values);
    expect.soft(middle, `median of ${what}`).toBeLessThan(most);
    const slow = Math.max(3 * most, 3 * worst(still));
    expect.soft(worst(values), `95% of ${what}`).toBeLessThan(slow);
  };
}
test.describe("21 layers", () => {
  test.use({ source: small });
  test.describe.configure({ timeout: 90_000, retries: 2 });
  test("a drag keeps up with the pointer", async ({ studio, page }, info) => {
    await expect(studio.layers()).toHaveCount(21);
    const check = limits(info, "21 layers", await idle(page), 4);
    check("resize", await resize(studio, page, 0));
    check("reorder", await reorder(studio, page, "Card 1", "Card 5"));
    check("move", await move(studio, page));
    check("spacing", await space(studio, page));
  });
});

test.describe("681 layers", () => {
  test.use({ source: large });
  test.describe.configure({ timeout: 240_000, retries: 2 });
  test("a drag keeps up with the pointer", async ({ studio, page }, info) => {
    const check = limits(info, "681 layers", await idle(page), 8);
    check("resize", await resize(studio, page, 5));
    check("resize all", await resize(studio, page, 0));
    check("reorder", await reorder(studio, page, "Row 1", "Row 9"));
    check("move", await move(studio, page));
    check("spacing", await space(studio, page));
  });
  test("a click selects soon", async ({ studio, page }, info) => {
    const times = await selects(studio, page);
    expect.soft(record(info, "681 layers, select", times)).toBeLessThan(300);
  });
  test("an edit is done soon", async ({ studio, page }, info) => {
    const times = await edits(studio, page);
    expect
      .soft(record(info, "681 layers, edit", times))
      .toBeLessThan(1600 + eventDelay);
  });
});

test.describe("501 layers", () => {
  test.use({ source: listOf(125) });
  test.describe.configure({ timeout: 180_000, retries: 2 });
  test("a choice shows at once", async ({ studio, page }, info) => {
    const { canvas, file } = await choices(studio, page);
    // 100 and 225 ms on a busy machine. It was 2000 and 1200 before the canvas went ahead.
    expect
      .soft(record(info, "501 layers, choice to canvas", canvas))
      .toBeLessThan(300);
    expect
      .soft(record(info, "501 layers, choice to file", file))
      .toBeLessThan(700);
  });
});

test.describe("typing a text", () => {
  test.describe.configure({ timeout: 240_000, retries: 2 });
  test.describe("in 3,481 layers", () => {
    test.use({ source: listOf(870) });
    test("draws every frame", async ({ studio, page }, info) => {
      await types(studio, page, info, "3,481 layers");
    });
  });
  test.describe("in 501 layers at several widths", () => {
    test.use({ source: listOf(125) });
    test("draws every frame", async ({ studio, page }, info) => {
      await studio.button("Compare widths").first().click();
      await expect(page.locator(".art[data-ready]")).toHaveCount(3);
      await types(studio, page, info, "501 layers, compared");
    });
  });
});

test("Studio starts from few files, and another screen opens in the same page", async ({
  studio,
  page,
}, info) => {
  let requests: string[] = [];
  page.on("request", (r) => requests.push(new URL(r.url()).pathname));
  const starts: number[] = [];
  for (let i = 0; i < 3; i++) {
    requests = [];
    const started = performance.now();
    await page.goto(studio.url, { waitUntil: "commit" });
    await expect(studio.layers().first()).toBeVisible({ timeout: 30_000 });
    await studio.loaded();
    starts.push(performance.now() - started);
    // There were more than 700, one for each module.
    expect.soft(requests.length).toBeLessThan(150);
  }
  expect.soft(record(info, "start", starts)).toBeLessThan(6000);

  const pages = page.getByRole("list", { name: "Open screens" });
  await page.getByRole("combobox", { name: "Screen" }).click();
  await page.getByRole("option", { name: /^gallery/ }).click();
  await expect(pages.getByRole("listitem")).toHaveCount(2);
  const times: number[] = [];
  for (let i = 0; i < 6; i++) {
    requests = [];
    const name = i % 2 ? "gallery" : "profile";
    const started = performance.now();
    await pages.getByRole("button", { name, exact: true }).click();
    await page.waitForFunction(
      (text) =>
        document.querySelector(".save-state")?.textContent === text &&
        !document.querySelector(".art:not([data-ready])"),
      `Saved to ${name}.tsx`,
    );
    times.push(performance.now() - started);
    expect.soft(requests.length).toBeLessThan(30);
  }
  expect.soft(record(info, "another screen", times)).toBeLessThan(2500);
});

test.describe("14 layers", () => {
  test.use({ source: profile });
  test("an edit is done soon", async ({ studio, page }, info) => {
    const times = await edits(studio, page);
    expect
      .soft(record(info, "14 layers, edit", times))
      .toBeLessThan(600 + eventDelay);
  });
});
