import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack gap={16} padding={24} width={400}>
      <Stack direction="row" gap={12}>
        <Text>Lin Park</Text>
        <Text variant="muted">Designer</Text>
      </Stack>
      <Text>One line too many</Text>
    </Stack>
  );
}
`;
test.use({ source, agent: "scripted" });

const shots = process.env.NOX_ASK_SHOTS;
const sizes = [
  [900, 420],
  [700, 480],
  [1280, 400],
] as const;

/** Whether a click in the middle of a button reaches it, and all of it is in the window. */
const reached = (button: Locator) =>
  button.evaluate((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    const top = document.elementFromPoint(x + width / 2, y + height / 2);
    const corner = document.elementFromPoint(x + 4, y + height - 4);
    return (
      node.contains(top) &&
      node.contains(corner) &&
      y + height <= innerHeight &&
      x + width <= innerWidth
    );
  });
/** The part of the selection in the pane that a box covers. */
async function covered(page: Page, box: Locator) {
  const pane = (await page.locator(".viewport").boundingBox())!;
  const own = (await box.boundingBox())!;
  const at = (await page.locator(".selection").first().boundingBox())!;
  const length = (...[a, b]: [number, number][]) =>
    Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));
  const across = (r: typeof pane): [number, number] => [r.x, r.x + r.width];
  const down = (r: typeof pane): [number, number] => [r.y, r.y + r.height];
  const seen: [number, number][] = [
    [Math.max(at.x, pane.x), Math.min(at.x + at.width, pane.x + pane.width)],
    [Math.max(at.y, pane.y), Math.min(at.y + at.height, pane.y + pane.height)],
  ];
  const area = (seen[0][1] - seen[0][0]) * (seen[1][1] - seen[1][0]);
  const hidden = length(seen[0], across(own)) * length(seen[1], down(own));
  return { visible: Math.round(area), hidden: Math.round(hidden) };
}
async function follow(page: Page) {
  const field = page.getByRole("textbox", { name: "Ask about the selection" });
  await page.keyboard.press("Control+k");
  await field.fill("Add a follow button");
  await field.press("Enter");
}

for (const [width, height] of sizes)
  test(`new code to run covers nothing that is selected at ${width}×${height}`, async ({
    studio,
    page,
  }) => {
    await studio.resize(width, height);
    await studio.selectLayer(0);
    await follow(page);
    const box = page.getByRole("region", { name: "Ask the assistant" });
    const button = (name: string) =>
      box.getByRole("button", { name, exact: true });
    await expect(button("Run code")).toBeVisible({ timeout: 20_000 });
    await expect
      .poll(async () => (await covered(page, box)).hidden)
      .toBeLessThan(1);
    expect((await covered(page, box)).visible).toBeGreaterThan(200);
    if (shots) await page.screenshot({ path: `${shots}/box-${width}.png` });
    for (const name of ["Run code", "Read it first", "Save", "Discard"])
      expect(await reached(button(name)), name).toBe(true);
  });

test("the request covers neither the draft nor its buttons in a low window", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await follow(page);
  const box = page.getByRole("region", { name: "Ask the assistant" });
  await expect(box.getByRole("button", { name: "Run code" })).toBeVisible({
    timeout: 20_000,
  });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+j");
  const dock = page.locator(".dock");
  const composer = page.getByRole("form", {
    name: "Continue the conversation",
  });
  for (const [width, height] of sizes) {
    await studio.resize(width, height);
    const bar = dock.getByRole("region", { name: "Ready for you to review" });
    for (const name of ["Save", "Discard"])
      await expect
        .poll(() => reached(bar.getByRole("button", { name, exact: true })), {
          message: `${name} at ${width}×${height}`,
        })
        .toBe(true);
    expect(
      await reached(composer.getByRole("button", { name: "Attach a picture" })),
    ).toBe(true);
    const own = (await composer.boundingBox())!;
    const above = (await dock.boundingBox())!;
    expect(above.y + above.height).toBeLessThanOrEqual(own.y + 1);
    // The question about the code is there too, further up.
    const run = dock.getByRole("button", { name: "Run code" });
    await run.evaluate((node) => node.scrollIntoView({ block: "nearest" }));
    expect(await reached(run)).toBe(true);
    if (shots) await page.screenshot({ path: `${shots}/dock-${width}.png` });
    await dock.evaluate((node) => (node.scrollTop = 0));
  }
});
