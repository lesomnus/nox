import type { Page } from "@playwright/test";
import { expect, test, type Studio } from "./studio";

const card = (name: string, extra = "") => `      <Box padding={8}${extra}>
        <Text>${name}</Text>
      </Box>
`;
const source = `import { Box, Layer, LayerItem, Stack, Text } from "@lesomnus/nox";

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
`;
test.use({ source });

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

/** Notes every style that an element gets from now on, also if it has it only for a moment. */
const noteStyles = (studio: Studio) =>
  studio
    .screen()
    .locator("#root")
    .evaluate((root) => {
      root.dataset.styles = "";
      new MutationObserver((records) => {
        for (const { target } of records)
          root.dataset.styles += `${(target as Element).getAttribute("style")}\n`;
      }).observe(root, { subtree: true, attributeFilter: ["style"] });
    });
const noted = async (studio: Studio) =>
  (await studio.screen().locator("#root").getAttribute("data-styles")) ?? "";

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
    const placed = await look(studio);
    const letGo = await holdDrafts(page);
    await noteStyles(studio);
    await pull(studio, drag);
    // Once the pointer rests, a style sheet shows the drag, and the elements are as before.
    await expect.poll(() => look(studio)).not.toEqual(placed);
    expect(await noted(studio)).toContain("!important");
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

test("a click after Escape does not come back over what is selected next", async ({
  studio,
  page,
}) => {
  const letGo = await holdDrafts(page);
  await pull(studio, order);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  const badge = studio.screen().getByText("Badge", { exact: true });
  await studio.click(badge, { modifiers: ["ControlOrMeta"] });
  const chosen = page.locator('[role=treeitem][aria-selected="true"]');
  await expect(chosen).toContainText("Badge");
  await page.keyboard.press("Escape");
  await expect(chosen).toContainText("LayerItem");
  letGo();
  await expect(page.locator(".save-state:not([data-behind])")).toContainText(
    "Saved to",
  );
  // The drag that was cancelled is over then.
  await page.waitForTimeout(1500);
  await expect(chosen).toContainText("LayerItem");
});

async function neverShown({ studio, page }: { studio: Studio; page: Page }) {
  const source = studio.read();
  const before = await markup(studio);
  let sent = () => {};
  const asked = new Promise<void>((resolve) => (sent = resolve));
  let letGo = () => {};
  const released = new Promise<void>((resolve) => (letGo = resolve));
  let drafted = 0;
  await page.route("**/__nox/server/v1/rpc", async (route) => {
    const body = route.request().postData() ?? "";
    if (body.includes('"task.batch"')) {
      sent();
      await released;
      const response = await route.fetch();
      drafted++;
      return route.fulfill({ response });
    }
    // The draft is there for a while before the server takes it back.
    if (body.includes('"task.rollback"')) await page.waitForTimeout(700);
    await route.continue();
  });
  // The box has no width, so nothing drawn on top of the draft could take it back.
  await studio.click(text(studio, "One"), { modifiers: ["ControlOrMeta"] });
  await page.keyboard.press("Escape");
  const { x, y } = await studio.center(studio.button("Resize right"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 90, y, { steps: 6 });
  // The pointer rests, and Studio asks for a draft right before the drag is cancelled.
  await asked;
  await page.keyboard.press("Escape");
  await expect.poll(() => markup(studio)).toBe(before);
  await studio
    .screen()
    .locator("#root")
    .evaluate((root) => {
      root.dataset.seen = "";
      const { innerHTML } = root;
      new MutationObserver(() => {
        if (!root.dataset.seen && root.innerHTML !== innerHTML)
          root.dataset.seen = root.innerHTML;
      }).observe(root, { subtree: true, childList: true, attributes: true });
    });
  letGo();
  await page.mouse.up();
  await studio.saved(source);
  await page.waitForTimeout(1000);
  expect(drafted).toBe(1);
  expect(await studio.screen().locator("#root").getAttribute("data-seen")).toBe(
    "",
  );
  // The next drag is shown and saved as usual.
  await pull(studio, drags["a gap"]);
  await page.mouse.up();
  await expect.poll(studio.read).not.toBe(source);
  await studio.saved(studio.read());
  await expect.poll(() => markup(studio)).not.toBe(before);
}
test("a draft that comes after Escape is never shown", neverShown);
test.describe("a screen that React cannot refresh in place", () => {
  // Fast Refresh finds no component in it, so the frame puts each version in the place of the last.
  test.use({
    source: source
      .replace(
        "import {",
        'import { Component as Base } from "react";\nimport {',
      )
      .replace(
        "export default function Team() {\n",
        "export default class Team extends Base {\n  render() {\n",
      )
      .replace(/\n}\n$/, "\n  }\n}\n"),
  });
  test("does not show a draft that comes after Escape either", neverShown);
});
