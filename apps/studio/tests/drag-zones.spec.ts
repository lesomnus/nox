import { expect, test, type Studio } from "./studio";

const card = (name: string) => `      <Box padding={16}>
        <Text>${name}</Text>
      </Box>
`;
const cards = (
  body: string,
) => `import { Box, Stack, Text } from "@lesomnus/nox";
export default function Cards() {
  return (
    <Stack gap={12} padding={20} width={400}>
${body}    </Stack>
  );
}
`;
const three = cards(card("One") + card("Two") + card("Three"));
test.use({ source: three });

/** Take a card and hold it over another one, at a part of its height. */
async function hold(
  studio: Studio,
  from: number,
  over: number,
  part: number,
  key?: "Control",
) {
  const { mouse } = studio.page;
  const start = await studio.box(studio.node(from));
  const target = await studio.box(studio.node(over));
  await studio.selectLayer(from);
  // Next to the text, on the padding.
  await mouse.move(start.x + start.width - 30, start.y + start.height / 2);
  await mouse.down();
  if (key) await studio.page.keyboard.down(key);
  await mouse.move(target.x + 100, target.y + target.height * part, {
    steps: 4,
  });
}

test("cards change places at the edges of each other", async ({
  studio,
  page,
}) => {
  const tag = page.locator(".beside .name-tag");
  await hold(studio, 1, 5, 0.9);
  await expect(tag).toHaveText("After Box");
  // Resting there changes nothing.
  await page.waitForTimeout(500);
  await expect(page.locator(".drop-target")).toHaveCount(0);
  await expect(studio.node(0)).toHaveText("TwoThreeOne");
  await page.mouse.up();
  await studio.saved(cards(card("Two") + card("Three") + card("One")));
  await page.keyboard.press("Control+z");
  await studio.saved(three);

  // Two pixels from the edge, without waiting.
  const start = await studio.box(studio.node(1));
  await hold(studio, 5, 1, 2 / start.height);
  await expect(tag).toHaveText("Before Box");
  await page.mouse.up();
  await studio.saved(cards(card("Three") + card("One") + card("Two")));
});

test("a card goes into another one after a moment or with Ctrl", async ({
  studio,
  page,
}) => {
  const inside = cards(
    `      <Box padding={16}>
        <Text>Two</Text>
        <Box padding={16}>
          <Text>One</Text>
        </Box>
      </Box>
` + card("Three"),
  );
  // The hint is there only for a moment.
  await page.evaluate(() => {
    const seen = new Set<string>();
    Object.assign(window, { seen });
    new MutationObserver(() =>
      seen.add(document.querySelector(".beside")?.textContent ?? ""),
    ).observe(document.body, { childList: true, subtree: true });
  });
  await hold(studio, 1, 3, 0.6);
  await expect(page.locator(".drop-target .name-tag")).toHaveText("Box → Box");
  await expect(page.locator(".beside")).toHaveCount(0);
  expect(
    await page.evaluate(() => [...(window as never as { seen: string }).seen]),
  ).toContainEqual(expect.stringContaining("hold still to go inside"));
  await page.mouse.up();
  await studio.saved(inside);
  await page.keyboard.press("Control+z");
  await studio.saved(three);
  await hold(studio, 1, 3, 0.6, "Control");
  const tag = page.locator(".drop-target .name-tag");
  await expect(tag).toHaveText("Box → Box", { timeout: 300 });
  await page.mouse.up();
  await page.keyboard.up("Control");
  await studio.saved(inside);
});

test("passing slowly over a card never puts anything inside", async ({
  studio,
  page,
}) => {
  await page.evaluate(() => {
    const labels = new Set<string>();
    Object.assign(window, { labels });
    new MutationObserver(() => {
      const label = document.querySelector(".drop-target")?.textContent;
      if (label) labels.add(label);
    }).observe(document.body, { childList: true, subtree: true });
  });
  const nested = () =>
    studio
      .screen()
      .locator("body")
      .evaluate(() => !!document.querySelector("#root > * > * > * > *"));
  expect(await nested()).toBe(false);
  // Places are the ones from before the drag.
  const target = await studio.box(studio.node(3));
  const from = target.y + target.height * 0.5;
  await hold(studio, 1, 3, 0.4);
  // Over a second in the middle of cards, and with rests that are too short to mean something.
  for (let i = 0; i < 24; i++) {
    await page.mouse.move(target.x + 100 + i * 8, from + (i % 2) * 2);
    await page.waitForTimeout(i % 8 ? 50 : 350);
    expect(await nested()).toBe(false);
  }
  expect(
    await page.evaluate(() => [
      ...(window as never as { labels: string[] }).labels,
    ]),
  ).toEqual([]);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await studio.saved(three);
});

test("holding still fills up a hint, and leaving again is seen at once", async ({
  studio,
  page,
}) => {
  // Places are the ones from before the drag.
  const around = await studio.box(studio.node(3));
  await hold(studio, 1, 3, 0.6);
  const hint = page.locator(".beside .hold");
  await expect(hint).toBeVisible();
  const duration = await hint.evaluate(
    (node) => parseFloat(getComputedStyle(node).animationDuration) * 1000,
  );
  expect(duration).toBeGreaterThanOrEqual(700);
  await expect(page.locator(".drop-target")).toBeVisible();
  const card = studio.screen().getByText("One").locator("xpath=..");
  const inside = card.locator("xpath=../..").locator("xpath=../..");
  await expect(studio.node(1)).toContainText("TwoOne");
  await expect(inside).toHaveCount(1);
  // The draft without it takes a while.
  await page.route("**/__nox/server/v1/rpc", async (route) => {
    if (route.request().postDataJSON().op === "task.batch")
      await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await page.mouse.move(around.x + 100, around.y + 1);
  await expect(page.locator(".beside .name-tag")).toHaveText("Before Box");
  // Until then the card takes no space inside the other one.
  await expect(card).toHaveCSS("position", "absolute", { timeout: 500 });
  await expect(page.locator(".drop-slot")).toHaveCount(0);
  // A request may still be held back.
  await page.unrouteAll({ behavior: "wait" });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await studio.saved(three);
});

test("the place that is shown is the one it gets, also before the app shows it", async ({
  studio,
  page,
}) => {
  // The draft takes a while, as on a busy machine.
  await page.route("**/__nox/server/v1/rpc", async (route) => {
    if (route.request().postDataJSON().op === "task.batch")
      await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  const two = await studio.box(studio.node(4));
  await hold(studio, 1, 3, 0.6);
  await page.keyboard.down("Control");
  await page.mouse.move(two.x + 40, two.y + two.height - 2);
  const line = page.locator(".drop-line");
  await expect(line).toBeVisible({ timeout: 1000 });
  await expect(page.locator(".drop-slot")).toHaveCount(0);
  const at = (await line.boundingBox())!;
  const box = await studio.box(studio.node(3));
  expect(at.y).toBeGreaterThan(two.y);
  expect(at.y).toBeLessThan(box.y + box.height);
  // Then the app has it there.
  await expect(page.locator(".drop-slot")).toBeVisible();
  await expect(line).toHaveCount(0);
  await expect(studio.node(1)).toContainText("TwoOne");
  await page.keyboard.up("Control");
  await page.mouse.up();
});

const dialog = `import { Dialog, DialogBody, Stack, Text } from "@lesomnus/nox";
export default function Closed() {
  return (
    <Stack gap={12} padding={20} width={400}>
      <Text>Move me</Text>
      <Dialog open={false} onClose={() => {}}>
        <DialogBody>
          <Text>Inside</Text>
        </DialogBody>
      </Dialog>
    </Stack>
  );
}
`;
test.describe("a closed dialog", () => {
  test.use({ source: dialog });
  test("opens while something is dragged into it", async ({ studio, page }) => {
    const row = async (index: number) => {
      const box = (await studio.layers().nth(index).boundingBox())!;
      return { x: box.x + 90, y: box.y + box.height / 2 };
    };
    const inside = studio.screen().getByText("Inside");
    await expect(inside).not.toBeVisible();
    const from = await row(1);
    const body = await row(3);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(body.x, body.y, { steps: 8 });
    await page.mouse.move(body.x + 1, body.y);
    await expect(inside).toBeVisible();
    await expect(studio.screen().getByRole("dialog")).toContainText("Move me");
    // Going somewhere else closes it again.
    await page.mouse.move(from.x, from.y, { steps: 4 });
    await expect(inside).not.toBeVisible();
    await page.mouse.move(body.x, body.y, { steps: 8 });
    await page.mouse.move(body.x + 1, body.y);
    await page.mouse.up();
    await expect
      .poll(studio.read)
      .toMatch(/<DialogBody>\s*<Text>Inside<\/Text>\s*<Text>Move me/);
    await expect(studio.screen().getByText("Move me")).toBeVisible();
  });
});
