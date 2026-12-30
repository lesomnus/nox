import type { Page } from "@playwright/test";
import { expect, test } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack gap={16} padding={24} width={400}>
      <Stack direction="row" gap={12}>
        <Text>Lin Park</Text>
        <Text variant="muted">Designer</Text>
      </Stack>
    </Stack>
  );
}
`;
test.use({ source, agent: "scripted" });

const parts = (page: Page) => ({
  input: page.getByRole("textbox", { name: "Request" }),
  chat: page.getByRole("log", { name: "Conversation" }),
  dock: page.getByRole("region", { name: "Ready for you to review" }),
  draft: page.getByRole("region", { name: "Changes in this draft" }),
  bar: page.getByRole("group", { name: "Draft on the canvas" }),
  art: page.frameLocator(".art iframe"),
  button: (name: string) => page.getByRole("button", { name, exact: true }),
});
async function ask(page: Page, prompt: string) {
  const { input } = parts(page);
  if (!(await input.isVisible())) await page.keyboard.press("Control+j");
  await input.fill(prompt);
  await input.press("Enter");
}
/** Nothing of an element is outside of the window or under something else. */
async function inSight(page: Page, name: string) {
  const target = parts(page).dock.getByRole("button", { name });
  const reachable = await target.evaluate((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    const hit = document.elementFromPoint(x + width / 2, y + height / 2);
    return node.contains(hit);
  });
  expect(reachable).toBe(true);
}

test("while the agent works, the person looks around and writes the next message", async ({
  studio,
  page,
}) => {
  process.env.NOX_STUDIO_SCRIPTED_PACE = "2500";
  try {
    const { input, bar, dock, chat, art, button } = parts(page);
    await studio.selectLayer(0);
    await ask(page, "Make this section more compact");
    await expect(button("Stop").first()).toBeVisible();
    await expect(input).toBeFocused();

    // The next message waits, and so does one that is taken back.
    await input.fill("Make the gap larger");
    await input.press("Enter");
    await input.fill("Change the title to Nobody");
    await input.press("Enter");
    const waiting = page.getByRole("list", { name: "Waiting messages" });
    await expect(waiting.getByRole("listitem")).toHaveCount(2);
    await button("Do not send “Change the title to Nobody”").click();
    await expect(waiting).toContainText("Make the gap larger");

    // Selecting, panning and trying the screen need no lease.
    await studio.selectLayer(2);
    await expect(page.getByRole("group", { name: "About" })).toContainText(
      "Text",
    );
    const before = await studio.box(studio.node(0));
    const { x, y } = (await page.locator(".viewport").boundingBox())!;
    await page.mouse.move(x + 60, y + 60);
    await page.mouse.wheel(0, 60);
    await expect
      .poll(async () => (await studio.box(studio.node(0))).y)
      .toBeLessThan(before.y - 30);
    await page.getByRole("radio", { name: "Preview" }).check();
    await expect(page.locator('.studio[data-mode="preview"]')).toBeVisible();
    await page.getByRole("radio", { name: "Design" }).check();
    await expect(button("Stop").first()).toBeVisible();

    // Then the waiting message refines the same draft.
    await expect(waiting).toHaveCount(0, { timeout: 15_000 });
    await expect(chat).toContainText("The gap is 16px now.");
    await expect(dock).toHaveCount(1);
    await expect(bar).toContainText("Draft in profile.tsx");
    await expect(art.locator('[data-nox-node="n0"]')).toHaveCSS("gap", "16px");
    expect(studio.read()).toBe(source);
    await bar.getByRole("button", { name: "Save" }).click();
    await expect.poll(studio.read).toContain("gap={16} padding={12}");
    await expect(dock).toHaveCount(0);
  } finally {
    delete process.env.NOX_STUDIO_SCRIPTED_PACE;
  }
});

test("a message that is written while the last one is handed over waits its turn", async ({
  studio,
  page,
}) => {
  const { input, chat, dock } = parts(page);
  const waiting = page.getByRole("list", { name: "Waiting messages" });
  // Both the message that begins a conversation and one that goes on with it.
  const held: (() => void)[] = [];
  await page.route(
    /__nox\/agent\/chats(\/[^/]+\/messages)?$/,
    async (route) => {
      if (route.request().method() === "POST")
        await new Promise<void>((resolve) => held.push(resolve));
      await route.continue();
    },
  );
  // The second one comes after a whole turn of the agent.
  const isHeld = () =>
    expect.poll(() => held.length, { timeout: 20_000 }).toBe(1);
  const twice = async (first: string, second: string) => {
    await ask(page, first);
    await isHeld();
    await input.fill(second);
    await input.press("Enter");
    await expect(input).toHaveValue("");
    await expect(waiting).toContainText(second);
    held.shift()!();
    // Once the agent is done, the one that waited is sent, and held as well.
    await isHeld();
    await expect(waiting).toHaveCount(0);
    held.shift()!();
  };
  await studio.selectLayer(0);
  await twice("Make this section more compact", "Make the gap larger");
  await expect(chat).toContainText("The gap is 16px now.", { timeout: 20_000 });
  await twice("Make the gap larger", "Make the gap larger");
  await expect(chat).toContainText("The gap is 24px now.", { timeout: 20_000 });
  await expect(dock).toHaveCount(1);
  expect(studio.read()).toBe(source);
});

test("Enter says why a message cannot be sent", async ({ studio, page }) => {
  const { input } = parts(page);
  const reason = page.getByRole("alert").filter({ hasText: "Allow at least" });
  const allowed = page.getByRole("group", { name: "The agent may change" });
  await studio.selectLayer(0);
  await page.keyboard.press("Control+j");
  for (const name of [/^Change layout/, /^Write custom/, /^Add interactive/])
    await allowed.getByRole("button", { name }).click();
  await input.fill("Make the gap larger");
  await expect(reason).toHaveCount(0);
  await input.press("Enter");
  await expect(reason).toBeVisible();
  await expect(input).toHaveValue("Make the gap larger");
  await allowed.getByRole("button", { name: /^Change layout/ }).click();
  await expect(reason).toHaveCount(0);
});

test("save and discard stay in sight below a long conversation", async ({
  studio,
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  const { chat, dock, button } = parts(page);
  await studio.selectLayer(0);
  await ask(page, "Hello");
  await expect(chat).toContainText("I am a script");
  // Nothing was drafted, so nothing was discarded.
  await expect(chat).not.toContainText("Discarded");
  await ask(page, "Add a follow button");
  // The question about new code has one place.
  await expect(button("Run code")).toHaveCount(1);
  await expect(button("Run code")).toBeInViewport({ ratio: 1 });
  // The canvas leads there when the chat is closed.
  await page.getByRole("tab", { name: "Properties" }).click();
  await expect(button("Run code")).toHaveCount(0);
  await button("Review code").click();
  await button("Run code").click();
  await expect(dock).toBeVisible();
  await inSight(page, "Save");
  await inSight(page, "Discard");
  // The newest message is there without scrolling, until the person goes back.
  await expect(parts(page).draft).toBeInViewport();
  const toEnd = button("Go to the latest message");
  await expect(toEnd).toHaveCount(0);
  await chat.hover();
  await page.mouse.wheel(0, -2000);
  await expect(toEnd).toBeVisible();
  await inSight(page, "Save");
  await toEnd.click();
  await expect(toEnd).toHaveCount(0);
});

test("changes open at the width of the window and select what they are about", async ({
  studio,
  page,
}) => {
  const { dock, draft, button, chat } = parts(page);
  await studio.selectLayer(3);
  await ask(page, "Add a follow button");
  // The code can be read before it runs.
  await button("Read it first").click();
  await expect(page.getByRole("dialog")).toContainText("const toggleFollow");
  await button("Close changes").click();
  await button("Run code").click();
  await expect(dock).toBeVisible();

  await draft.getByRole("button", { name: /Changed the layout/ }).click();
  const added = page.getByRole("treeitem", { name: /Button/ });
  await expect(added).toHaveAttribute("aria-selected", "true");
  await studio.selectLayer(2);
  await chat.getByRole("button", { name: /^Added Button to Stack/ }).click();
  await expect(added).toHaveAttribute("aria-selected", "true");

  await draft.getByRole("button", { name: "Compare" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Pictures" }).check();
  await expect(
    dialog.getByRole("img", { name: "The screen before" }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("img", { name: "The screen after" }),
  ).toBeVisible();
  await dialog.getByRole("radio", { name: "Side by side" }).check();
  await expect(dialog.locator('[data-kind="keyword"]').first()).not.toHaveCSS(
    "color",
    await dialog
      .locator("code")
      .first()
      .evaluate((n) => getComputedStyle(n).color),
  );
  const table = dialog.getByRole("group", { name: /^Changes in / });
  await expect(table).toHaveAttribute("data-style", "split");
  await expect(dialog).toContainText("1 of 3");
  expect((await table.boundingBox())!.width).toBeGreaterThan(1000);
  await button("Next change").click();
  await expect(dialog).toContainText("2 of 3");
  await expect(table.locator("[data-current]")).toContainText(
    "useState(false)",
  );
  await dialog.getByRole("radio", { name: "Unified" }).check();
  await expect(table).toHaveAttribute("data-style", "unified");
  await expect(table).toContainText("setFollowing((value) => !value);");
  await button("Close changes").click();
  await expect(dialog).toHaveCount(0);
  // The choice stays.
  await draft.getByRole("button", { name: "Compare" }).click();
  await expect(table).toHaveAttribute("data-style", "unified");
});

test.describe("a tall screen", () => {
  test.use({ source: source.replace("padding={24}", "padding={60}") });
  test("a request waits until the screen before it is in a picture", async ({
    studio,
    page,
  }) => {
    const { dock, draft } = parts(page);
    // Longer than the agent takes to change something.
    let slowed = false;
    await page.route(/\/frame[^/]*\/capture\./, async (route) => {
      slowed = true;
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.continue();
    });
    await studio.selectLayer(0);
    // The canvas may not even show this one yet.
    await studio.field("gap").fill("20");
    await studio.field("gap").press("Enter");
    await ask(page, "Make this section more compact");
    await expect(dock).toBeVisible({ timeout: 20_000 });
    await draft.getByRole("button", { name: "Compare" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: "Pictures" }).check();
    const picture = (name: string) =>
      dialog.getByRole("img", { name: `The screen ${name}` });
    await expect(picture("after")).toBeVisible();
    // The smaller padding makes the screen lower, so neither is the other one.
    const height = async (name: string) =>
      Number(await picture(name).getAttribute("height"));
    expect(await height("before")).toBeGreaterThan(await height("after"));
    expect(slowed).toBe(true);
  });

  test("a picture that was not ready is taken below the draft", async ({
    studio,
    page,
  }) => {
    const { dock, draft, art } = parts(page);
    let go = () => {};
    const held = new Promise<void>((resolve) => (go = resolve));
    await page.route(/\/frame[^/]*\/capture\./, async (route) => {
      await held;
      await route.continue();
    });
    await studio.selectLayer(0);
    await ask(page, "Make this section more compact");
    await expect(dock).toBeVisible({ timeout: 20_000 });
    const root = art.locator('[data-nox-node="n0"]');
    const padding = await root.evaluate((n) => getComputedStyle(n).paddingTop);
    expect(padding).not.toBe("60px");
    go();
    await draft.getByRole("button", { name: "Compare" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: "Pictures" }).check();
    const picture = (name: string) =>
      dialog.getByRole("img", { name: `The screen ${name}` });
    await expect(picture("after")).toBeVisible();
    await expect(dialog).toContainText("The picture was not ready.");
    await dialog.getByRole("button", { name: "Take it now" }).click();
    await expect(picture("before")).toBeVisible();
    const height = async (name: string) =>
      Number(await picture(name).getAttribute("height"));
    expect(await height("before")).toBeGreaterThan(await height("after"));
    // The canvas had the draft all the time.
    await expect(root).toHaveCSS("padding-top", padding);
  });

  test("an edit that is still being saved is in the picture before a request", async ({
    studio,
    page,
  }) => {
    const { input, dock, draft } = parts(page);
    let save = () => {};
    const held = new Promise<void>((resolve) => (save = resolve));
    await page.route("**/__nox/server/v1/rpc", async (route) => {
      if (route.request().postData()?.includes('"task.run"')) await held;
      await route.continue();
    });
    await studio.selectLayer(0);
    const saving = page.waitForRequest((r) =>
      Boolean(r.postData()?.includes('"task.run"')),
    );
    await studio.field("gap").fill("20");
    await studio.field("gap").press("Enter");
    await saving;
    await ask(page, "Make this section more compact");
    // The request is on its way.
    await expect(input).toHaveValue("");
    save();
    await expect(dock).toBeVisible({ timeout: 20_000 });
    await draft.getByRole("button", { name: "Compare" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: "Pictures" }).check();
    await expect(
      dialog.getByRole("img", { name: "The screen before" }),
    ).toBeVisible();
  });
});

test("a request that lost its draft to another editor is sent again", async ({
  studio,
  page,
}) => {
  const { chat, dock, button, art } = parts(page);
  await studio.selectLayer(0);
  await ask(page, "Make this section more compact");
  await expect(dock).toBeVisible();
  // The agent changed this property as well.
  const newer = source
    .replace("Designer", "Engineer")
    .replace("gap={16}", "gap={10}");
  studio.write(newer);
  await expect(chat).toContainText("was saved outside Studio");
  await expect(dock).toHaveCount(0);
  await expect(art.getByText("Engineer")).toBeVisible();
  await button("Try again on the new version").click();
  await expect(dock).toBeVisible();
  await expect(art.locator('[data-nox-node="n0"]')).toHaveCSS("gap", "6px");
  await dock.getByRole("button", { name: "Save" }).click();
  await studio.saved(
    newer.replace("gap={10} padding={24}", "gap={6} padding={12}"),
  );
});

test("marks point at changes without coloring the design, and can be hidden", async ({
  studio,
  page,
}) => {
  const { bar, dock } = parts(page);
  await studio.selectLayer(0);
  await ask(page, "Make this section more compact");
  await expect(dock).toBeVisible();
  const mark = page.locator(".agent-mark");
  await expect(mark).toHaveCount(1);
  await expect(mark).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await bar.getByRole("button", { name: "Hide marks" }).click();
  await expect(mark).toHaveCount(0);
  await bar.getByRole("button", { name: "Show marks" }).click();
  await expect(mark).toHaveCount(1);
});

test("nothing that discarded code left on the page stays there", async ({
  studio,
  page,
}) => {
  const { art, button, dock } = parts(page);
  await studio.selectLayer(0);
  await studio.loaded();
  /** Leaves something on the page, as the code of a draft can. */
  const leave = () =>
    art.locator("body").evaluate((body) => {
      const frame = document.createElement("iframe");
      frame.title = "Left behind";
      body.append(frame);
    });
  const left = art.locator("iframe[title='Left behind']");
  // Without code there is nothing to clean up, and the app keeps what it was doing.
  await ask(page, "Make this section more compact");
  await expect(dock).toBeVisible();
  await leave();
  await button("Discard").first().click();
  await expect(dock).toHaveCount(0);
  await expect(studio.node(0)).toHaveCSS("gap", "16px");
  await expect(left).toHaveCount(1);

  await ask(page, "Add a follow button");
  await button("Run code").click();
  await expect(studio.screen().getByRole("button")).toHaveText("Follow");
  await button("Discard").first().click();
  await expect(left).toHaveCount(0);
  await expect(studio.screen().getByRole("button")).toHaveCount(0);
  await expect(studio.node(0)).toHaveCSS("gap", "16px");
  await studio.loaded();
  expect(studio.read()).toBe(source);
});
