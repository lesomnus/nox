import { loadavg } from "node:os";
import type { Page, TestInfo } from "@playwright/test";
import { expect, test, type Studio } from "./studio";

const card = (i: number) => `        <Box padding={8} background="surface">
          <Text>Card ${i}</Text>
        </Box>
`;
/** 21 layers: a header, a paragraph, a grid of six cards and a row of buttons. */
const small = `import { Box, Button, Grid, Stack, Text } from "@lesomnus/nox";

export default function Team() {
  return (
    <Stack width={440} gap={16} padding={24} background="surface">
      <Stack direction="row" align="center" gap={12}>
        <Text variant="title">Team</Text>
        <Text variant="muted">6 members</Text>
      </Stack>
      <Text>Everybody who works on this project.</Text>
      <Grid columns={2} gap="sm">
${[1, 2, 3, 4, 5, 6].map(card).join("")}      </Grid>
      <Stack direction="row" gap="sm">
        <Button type="button">Invite</Button>
        <Button type="button">Leave</Button>
      </Stack>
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
/** 681 layers: 170 rows of four. */
const large = `import { Box, Stack, Text } from "@lesomnus/nox";

export default function Big() {
  return (
    <Stack width={440} gap={8} padding={16}>
${Array.from(
  { length: 170 },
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

/**
 * The limits are generous, because other work can run on the same machine. What is aimed at is
 * 16 to 25 ms for a move, or 50 ms on the large screen, and 250 or 800 ms for an edit.
 */
test.describe("21 layers", () => {
  test.use({ source: small });
  test("a drag keeps up with the pointer", async ({ studio, page }, info) => {
    await expect(studio.layers()).toHaveCount(21);
    const resizing = await resize(studio, page, 0);
    expect.soft(record(info, "21 layers, resize", resizing)).toBeLessThan(120);
    const moving = await reorder(studio, page, "Card 1", "Card 5");
    expect.soft(record(info, "21 layers, reorder", moving)).toBeLessThan(120);
  });
});

test.describe("681 layers", () => {
  test.use({ source: large });
  test.describe.configure({ timeout: 240_000 });
  test("a drag keeps up with the pointer", async ({ studio, page }, info) => {
    // The middle of the outer layer is far below the window.
    const resizing = await resize(studio, page, 1);
    expect.soft(record(info, "681 layers, resize", resizing)).toBeLessThan(350);
    const moving = await reorder(studio, page, "Row 1", "Row 9");
    expect.soft(record(info, "681 layers, reorder", moving)).toBeLessThan(350);
  });
  test("an edit is done soon", async ({ studio, page }, info) => {
    const times = await edits(studio, page);
    expect.soft(record(info, "681 layers, edit", times)).toBeLessThan(1600);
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
  expect.soft(record(info, "start", starts)).toBeLessThan(10_000);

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
  expect.soft(record(info, "another screen", times)).toBeLessThan(3000);
});

test.describe("14 layers", () => {
  test.use({ source: profile });
  test("an edit is done soon", async ({ studio, page }, info) => {
    const times = await edits(studio, page);
    expect.soft(record(info, "14 layers, edit", times)).toBeLessThan(600);
  });
});
