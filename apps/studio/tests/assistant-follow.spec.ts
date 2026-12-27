import { shoot } from "./replay";
import { expect, test } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack gap={16} padding={24} width={400}>
      <Text>Lin Park</Text>
      <Text variant="muted">Designer</Text>
    </Stack>
  );
}
`;
test.use({ source, agent: "scripted" });

test("a long message that waits can be taken back", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await page.keyboard.press("Control+j");
  const input = page.getByRole("textbox", { name: "Request" });
  await input.fill("Wait");
  await input.press("Enter");
  const stop = page
    .getByRole("form", { name: "Continue the conversation" })
    .getByRole("button", { name: "Stop" });
  await expect(stop).toBeVisible();
  await input.fill(`Change the title to ${"a very long name ".repeat(20)}`);
  await input.press("Enter");
  const waiting = page.getByRole("list", { name: "Waiting messages" });
  await expect(waiting).toBeVisible();
  await shoot(page, "queue");
  const { x, width } = (await waiting.boundingBox())!;
  const back = waiting.getByRole("button", { name: /^Do not send/ });
  const at = (await back.boundingBox())!;
  expect(at.x + at.width).toBeLessThanOrEqual(x + width);
  expect(x + width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await back.click();
  await expect(waiting).toHaveCount(0);
  await stop.click();
});

test("the conversation follows its end when it gets shorter, until somebody scrolls up", async ({
  studio,
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 560 });
  await studio.selectLayer(0);
  await page.keyboard.press("Control+j");
  const input = page.getByRole("textbox", { name: "Request" });
  await input.fill("Think it over");
  await input.press("Enter");
  const log = page.getByRole("log", { name: "Conversation" });
  await expect(
    page.getByRole("region", { name: "Ready for you to review" }),
  ).toBeVisible();
  const latest = page.getByRole("button", { name: "Go to the latest message" });
  const pane = page.locator(".thread");
  const rest = () =>
    log.evaluate((node) => {
      let at: HTMLElement | null = node as HTMLElement;
      while (at && at.scrollHeight - at.clientHeight < 2) at = at.parentElement;
      return at ? at.scrollHeight - at.clientHeight - at.scrollTop : 0;
    });
  await expect.poll(rest).toBeLessThan(2);

  // The end goes away and more comes in its place, before the browser says that it moved.
  await log.evaluate(async (node) => {
    const more = document.createElement("div");
    more.style.height = "900px";
    node.append(more);
    const frames = async (n: number) => {
      while (n--) await new Promise(requestAnimationFrame);
    };
    await frames(3);
    // Not in a frame, whose end would tell of the new size first.
    await new Promise((resolve) => setTimeout(resolve));
    more.style.height = "100px";
    // Something looks at the layout, which moves the pane up at once.
    let pane = node.parentElement!;
    while (!pane.scrollTop) pane = pane.parentElement!;
    void pane.scrollTop;
    more.style.height = "1500px";
    await frames(3);
  });
  await expect.poll(rest).toBeLessThan(2);
  await expect(latest).toHaveCount(0);

  const { x, y, width, height } = (await pane.boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.wheel(0, -400);
  await expect(latest).toBeVisible();
  await log.evaluate((node) => {
    (node.lastElementChild as HTMLElement).style.height = "1800px";
  });
  await expect.poll(rest).toBeGreaterThan(300);
  await latest.click();
  await expect.poll(rest).toBeLessThan(2);

  // The search of the browser and a screen reader scroll without the pointer or a key.
  await page.waitForFunction(
    (since) => performance.now() - since > 1000,
    await page.evaluate(() => performance.now()),
  );
  await log.evaluate((node) => node.firstElementChild!.scrollIntoView());
  await expect(latest).toBeVisible();
  await expect.poll(rest).toBeGreaterThan(300);
});
