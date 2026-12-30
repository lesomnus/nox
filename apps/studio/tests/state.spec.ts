import { expect, profile, test } from "./studio";
import { readFileSync } from "node:fs";

const detail = readFileSync("apps/studio/fixtures/detail.tsx", "utf8");

test("the app keeps its state while its source changes", async ({
  studio,
  page,
}) => {
  const follow = studio.screen().locator("button");
  await page.keyboard.press("p");
  await follow.click();
  await expect(follow).toHaveText("Following");
  await page.keyboard.press("Control+e");
  await studio.selectLayer(0);
  await studio.dragBy(page.getByText("Gap", { exact: true }), 9, 0);
  // The app itself renders the draft, not only an overlay on it.
  await expect(studio.node(0)).toHaveCSS("gap", "25px");
  await expect(follow).toHaveText("Following");
  await page.mouse.up();
  await studio.saved(profile.replace("gap={16}", "gap={25}"));
  await expect(follow).toHaveText("Following");
  await page.keyboard.press("Control+z");
  await studio.saved(profile);
  await expect(studio.node(0)).toHaveCSS("gap", "16px");
  await expect(follow).toHaveText("Following");
});

test("Ctrl+Alt passes clicks to the app while designing", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  const follow = studio.screen().locator("button");
  const { x, y } = await studio.center(follow);
  await page.mouse.move(x, y);
  await page.keyboard.down("Control");
  await page.keyboard.down("Alt");
  await expect(page.locator(".viewport")).toHaveAttribute("data-passing");
  await expect(page.locator(".save-state")).toContainText("Using the running");
  await page.mouse.click(x, y);
  await expect(follow).toHaveText("Following");
  await page.keyboard.up("Alt");
  await page.keyboard.up("Control");
  await expect(page.locator(".save-state")).toContainText("Saved to");
  await expect(page.getByRole("radio", { name: "Design" })).toBeChecked();
  // The selection did not move, and clicks select again.
  await expect(studio.layers().nth(0)).toHaveAttribute("aria-selected", "true");
  await page.mouse.click(x, y);
  await expect(follow).toHaveText("Following");
  await expect(studio.layers().nth(4)).toHaveAttribute("aria-selected", "true");
  expect(studio.read()).toBe(profile);
});

test("Preview shows only the app and its frame", async ({ studio, page }) => {
  const before = (await page.locator(".art").boundingBox())!;
  await page.keyboard.press("p");
  await expect(studio.layers()).toHaveCount(0);
  await expect(page.locator(".inspector")).toHaveCount(0);
  const after = (await page.locator(".art").boundingBox())!;
  expect(after.x).toBeCloseTo(before.x, 0);
  await page.keyboard.press("v");
  await expect(studio.layers()).toHaveCount(5);
});

test.describe("a form", () => {
  test.use({ source: detail });
  test("typed text survives an edit of a prop beside it", async ({
    studio,
    page,
  }) => {
    const input = studio.screen().locator("#detail-name");
    await input.scrollIntoViewIfNeeded();
    const { x, y } = await studio.center(input);
    await page.mouse.move(x, y);
    await page.keyboard.down("Control");
    await page.keyboard.down("Alt");
    await expect(page.locator(".viewport")).toHaveAttribute("data-passing");
    await page.mouse.click(x, y);
    // The frame gets the click in its own process.
    await expect(input).toBeFocused();
    await page.keyboard.up("Alt");
    await page.keyboard.up("Control");
    await page.keyboard.press("Control+a");
    await page.keyboard.type("Someone else");
    await expect(input).toHaveValue("Someone else");
    await studio.selectLayer(0);
    const gap = studio.field("gap");
    await gap.fill("21");
    await gap.press("Enter");
    await expect.poll(studio.read).not.toBe(detail);
    await expect(page.locator(".save-state")).toContainText("Saved to");
    await expect(input).toHaveValue("Someone else");
  });

  test("gets a Ctrl+Alt click that comes before the word of Studio about it", async ({
    studio,
    page,
  }) => {
    // The browser can handle a click before a message that was sent earlier.
    await page.addInitScript(() => {
      if (parent === window) return;
      let late: MessageEvent[] | undefined;
      addEventListener("message", (e) => {
        if (!late || !e.isTrusted) return;
        e.stopImmediatePropagation();
        late.push(e);
      });
      addEventListener("hold", () => (late = []));
      addEventListener("release", () => {
        const held = late ?? [];
        late = undefined;
        for (const { data, origin } of held)
          dispatchEvent(
            new MessageEvent("message", { data, origin, source: parent }),
          );
      });
    });
    await page.reload();
    await expect(studio.layers().first()).toBeVisible({ timeout: 20000 });
    await studio.loaded();
    const input = studio.screen().locator("#detail-name");
    await input.scrollIntoViewIfNeeded();
    const { x, y } = await studio.center(input);
    await page.mouse.move(x, y);
    const frame = studio.screen().locator("body");
    await frame.evaluate(() => dispatchEvent(new Event("hold")));
    await page.keyboard.down("Control");
    await page.keyboard.down("Alt");
    await expect(page.locator(".viewport")).toHaveAttribute("data-passing");
    await page.mouse.click(x, y);
    await expect(input).toBeFocused();
    await frame.evaluate(() => dispatchEvent(new Event("release")));
    await page.keyboard.up("Alt");
    await page.keyboard.up("Control");
    await page.keyboard.press("Control+a");
    await page.keyboard.type("Someone else");
    await expect(input).toHaveValue("Someone else");
    expect(studio.read()).toBe(detail);
  });
});

test("a syntax error is listed with its line and keeps the screen", async ({
  studio,
  page,
}) => {
  studio.write(
    profile.replace("<Text>Designer</Text>", "<Text>Designer</Tex>"),
  );
  const notice = page.locator(".problem-notice");
  await expect(notice).toContainText("syntax error");
  await expect(page.locator(".save-state")).toContainText("problem");
  await expect(studio.screen().locator("body")).toContainText("Lin Park");
  await notice
    .getByRole("button", { name: /Line 8/ })
    .first()
    .click();
  const line = page
    .getByLabel(/^Source of/)
    .locator("[data-problem]")
    .first();
  await expect(line).toBeInViewport();
  await expect(line).toContainText("</Tex>");
  studio.write(profile);
  await expect(notice).toHaveCount(0);
});

test("a frame gets a version whose update was lost", async ({
  studio,
  page,
}) => {
  let lost = 0;
  let losing = false;
  // Vite's own connection of the frame.
  await page.routeWebSocket(/screen\.localhost/, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((data) => {
      if (losing && JSON.parse(String(data)).type === "update") lost++;
      else socket.send(data);
    });
  });
  await page.reload();
  await studio.loaded();
  const follow = studio.screen().locator("button");
  await expect(studio.layers().first()).toBeVisible();
  await page.keyboard.press("p");
  await expect(studio.layers()).toHaveCount(0);
  await follow.click();
  await expect(follow).toHaveText("Following");
  await page.keyboard.press("Control+e");
  const before = studio.read();
  await studio.writeOutside(before.replace("return (", "return ( // One\n"));
  expect(lost).toBe(0);
  losing = true;
  await studio.writeOutside(before.replace("gap={16}", "gap={25}"));
  expect(lost).toBeGreaterThan(0);
  await expect(studio.node(0)).toHaveCSS("gap", "25px");
  await expect(follow).toHaveText("Following");
});
