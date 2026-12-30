import type { Page } from "@playwright/test";
import { expect, test, type Studio } from "./studio";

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
const shoot = (page: Page, name: string) =>
  shots ? page.screenshot({ path: `${shots}/${name}.png` }) : undefined;

const parts = (page: Page) => {
  const box = page.getByRole("region", { name: "Ask the assistant" });
  return {
    box,
    field: page.getByRole("textbox", { name: "Ask about the selection" }),
    in: (name: string) => box.getByRole("button", { name, exact: true }),
    banner: page.locator(".holder-banner"),
    work: page.locator(".agent-work"),
    marks: page.locator(".overlay .mark-open"),
    card: (name: string) => page.getByRole("group", { name, exact: true }),
    dock: page.getByRole("log", { name: "Conversation" }),
  };
};
/** Asks for the script that changes, adds and removes something, and waits for its draft. */
async function polish(page: Page) {
  const { field, in: button } = parts(page);
  await page.keyboard.press("Control+k");
  await field.fill("Polish this card");
  await field.press("Enter");
  await expect(button("Save")).toBeVisible({ timeout: 20_000 });
}

test("a request is asked, followed, refined and accepted next to the layers", async ({
  studio,
  page,
}) => {
  const { box, field, in: button, banner, work } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+k");
  await expect(field).toBeFocused();
  await expect(box.locator("header")).toContainText("in ProfileCard");
  await expect(
    box.getByRole("list", { name: "Ideas for the selection" }),
  ).toContainText("Make this responsive below 480px");
  await shoot(page, "1-ask");

  await field.fill("Make this section more compact");
  await field.press("Enter");
  await expect(button("Stop")).toBeVisible();
  await expect(box.getByRole("status")).not.toBeEmpty();
  await expect(work.first()).toBeVisible();
  await expect(banner).toHaveCount(0);
  await expect(field).toBeFocused();
  await shoot(page, "2-working");

  await expect(button("Save")).toBeVisible();
  await expect(work).toHaveCount(0);
  await expect(box).toContainText("more compact now");
  // The agent has taken the file, worked and given it back, and the cursor is where it was.
  await expect(field).toBeFocused();
  await shoot(page, "3-draft");
  await page.keyboard.type("Change the title to Mina");
  await page.keyboard.press("Enter");
  await expect(box).toContainText("The title says “Mina” now.");
  await button("Save").click();
  await expect(box).toHaveCount(0);
  await expect.poll(() => studio.read()).toMatch(/gap=\{8\}[\s\S]*Mina/);
});

test("the same conversation is in the panel, and the box can be left at any time", async ({
  studio,
  page,
}) => {
  const { box, field, in: button, banner, dock } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+k");
  await field.fill("Make this section more compact");
  await field.press("Enter");
  await expect(button("Stop")).toBeVisible();
  // A second request waits for the first one.
  await field.fill("Change the title to Mina");
  await field.press("Enter");
  await expect(
    box.getByRole("list", { name: "Waiting requests" }),
  ).toContainText("Change the title to Mina");
  await field.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(banner).toBeVisible();
  await page.keyboard.press("Control+j");
  await expect(dock).toContainText("The title says “Mina” now.", {
    timeout: 20_000,
  });
  await expect(dock.getByRole("article")).toHaveCount(2);
  // The box shows the draft that is there.
  await page.getByRole("region", { name: "Canvas" }).focus();
  await page.keyboard.press("Control+k");
  await expect(button("Discard")).toBeVisible();
  await expect(banner).toHaveCount(0);
  await button("Discard").click();
  await expect(box).toHaveCount(0);
  await studio.saved(source);
});

test("stops in place, and says so", async ({ studio, page }) => {
  const { box, field, in: button } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+k");
  await field.fill("Wait");
  await field.press("Enter");
  await button("Stop").click();
  await expect(box).toContainText("Stopped. Nothing was changed.");
  await expect(field).toBeFocused();
  await studio.saved(source);
});

test("opens from the menu and from the selection, with ideas, actions and earlier requests", async ({
  studio,
  page,
}) => {
  const { box, field, in: button } = parts(page);
  await studio.selectLayer(0);
  await page
    .getByRole("button", { name: "Ask the assistant about this" })
    .click();
  await expect(field).toBeFocused();
  await field.press("Escape");

  const at = await studio.center(studio.node(4));
  await page.mouse.click(at.x, at.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Ask assistant…" }).click();
  await expect(field).toBeFocused();
  await expect(box.locator("header")).toContainText("Text");

  await field.fill("/lo");
  await expect(box.getByRole("list", { name: "Actions" })).toContainText(
    "/loading",
  );
  await shoot(page, "4-actions");
  await field.press("Tab");
  await expect(field).toHaveValue("Add a loading state");
  await field.fill("Change the title to Mina");
  await field.press("Enter");
  await expect(button("Discard")).toBeVisible();
  await field.press("ArrowUp");
  await expect(field).toHaveValue("Change the title to Mina");
  await field.press("ArrowDown");
  await expect(field).toHaveValue("");
  await button("Discard").click();
  await studio.saved(source);
});

test("each change has a mark with its code, and one can be taken back alone", async ({
  studio,
  page,
}) => {
  const { marks, card, in: button } = parts(page);
  await studio.selectLayer(0);
  await polish(page);
  await expect(marks).toHaveCount(3);
  await expect(page.locator(".agent-mark")).toHaveCount(2);
  await shoot(page, "5-marks");

  await page.locator('.overlay .mark-open[data-kind="removed"]').click();
  const removed = card("Removed Text");
  await expect(removed).toContainText("One line too many");
  await shoot(page, "6-removed");
  // The keyboard is still on the mark.
  await page.keyboard.press("Escape");
  await expect(removed).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(removed).toBeVisible();
  await removed.getByRole("button", { name: "Take back" }).click();
  await expect(removed).toHaveCount(0);
  await expect(marks).toHaveCount(2);

  await page.locator('.overlay .mark-open[data-kind="changed"]').click();
  const changed = card("Changed Stack");
  await expect(changed).toContainText("gap={16}");
  await expect(changed).toContainText("gap={20}");
  await shoot(page, "7-changed");
  await changed.getByRole("button", { name: "Take back" }).click();
  await expect(marks).toHaveCount(1);
  // It is an edit of the draft like any other.
  await page.getByRole("region", { name: "Canvas" }).focus();
  await page.keyboard.press("Control+z");
  await expect(marks).toHaveCount(2);
  await page.keyboard.press("Control+Shift+z");
  await expect(marks).toHaveCount(1);

  await button("Save").click();
  await expect
    .poll(() => studio.read())
    .toBe(
      source
        .replace("import { Stack, Text }", "import { Stack, Text, Divider }")
        .replace("too many</Text>\n", "too many</Text>\n      <Divider />\n"),
    );
});

test("the changes are listed in words while there is no mark to click", async ({
  studio,
  page,
}) => {
  const { box, marks, in: button } = parts(page);
  await studio.selectLayer(0);
  await polish(page);
  await expect(box).toContainText("Click a mark to see one change");
  await button("Hide marks").click();
  await expect(marks).toHaveCount(0);
  await expect(box).not.toContainText("Click a mark");
  await expect(
    box.getByRole("list", { name: "Changes in this draft" }),
  ).toContainText("Changed the layout of ProfileCard in profile.tsx");
  await button("Show marks").click();
  await expect(box).toContainText("Click a mark to see one change");
});

test("the panel shows what the agent says and does, and points at the layers", async ({
  studio,
  page,
}) => {
  const { dock } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+j");
  const input = page.getByRole("textbox", { name: "Request" });
  await input.fill("Polish this card");
  await input.press("Enter");
  // The conversation can appear after the agent has gone on, and has what it thought anyway.
  const thought = dock.getByText("The space between the parts is uneven.");
  await expect(thought).toBeVisible();
  const composer = page.getByRole("form", {
    name: "Continue the conversation",
  });
  await expect(composer.getByRole("button", { name: "Stop" })).toBeVisible();
  await expect(composer.locator(".elapsed")).toHaveText(/^\d+ s$/);
  // What it says comes between the steps, before the end.
  await expect(dock).toContainText("First the space between the parts.");
  await shoot(page, "8-panel");
  await expect(dock).toContainText("This is calmer now", { timeout: 20_000 });
  await expect(thought).toHaveCount(1);
  await expect(dock.locator(".tool").first()).toContainText("uneven");
  await expect(dock.locator(".usage")).toContainText(
    /tokens · (under 1|\d+) s/,
  );
  // The selected layer is outlined anyway.
  await studio.selectLayer(1);
  await dock.getByRole("button", { name: /gap/ }).hover();
  await expect(page.locator(".overlay .hover")).toBeVisible();
  await shoot(page, "9-step");
  await input.press("ArrowUp");
  await expect(input).toHaveValue("Polish this card");
});

test("every mark can be clicked while the container is selected", async ({
  studio,
  page,
}) => {
  const { marks, card } = parts(page);
  await studio.selectLayer(0);
  await polish(page);
  await expect(marks).toHaveCount(3);
  await expect(page.locator(".overlay .spacing").first()).toBeAttached();
  // What is on top of the middle of each.
  const hits = await marks.evaluateAll((all) =>
    all.map((mark) => {
      const { x, y, width, height } = mark.getBoundingClientRect();
      const top = document.elementFromPoint(x + width / 2, y + height / 2);
      return mark.contains(top) ? "mark" : top?.className;
    }),
  );
  expect(hits).toEqual(["mark", "mark", "mark"]);
  for (const [kind, name] of [
    ["added", "Added Divider"],
    ["removed", "Removed Text"],
    ["changed", "Changed Stack"],
  ]) {
    const { x, y, width, height } = (await page
      .locator(`.overlay .mark-open[data-kind="${kind}"]`)
      .boundingBox())!;
    await page.mouse.click(x + width / 2, y + height / 2);
    await expect(card(name)).toBeVisible();
  }
});

test("taking back a change says that it is about every request of the draft", async ({
  studio,
  page,
}) => {
  const { field, in: button, card } = parts(page);
  await studio.selectLayer(0);
  await polish(page);
  await page.locator('.overlay .mark-open[data-kind="changed"]').click();
  await expect(card("Changed Stack")).toContainText(
    /Resets gap: all that this draft changed on this element\./,
  );
  await field.fill("Make the gap larger");
  await field.press("Enter");
  await expect(button("Save")).toBeVisible({ timeout: 20_000 });
  // It is still open.
  const change = card("Changed Stack");
  await expect(change).toContainText("gap={28}");
  await expect(change).toContainText("also from earlier requests");
  await shoot(page, "take-back");
  await change.getByRole("button", { name: "Take back" }).click();
  await button("Save").click();
  await expect.poll(() => studio.read()).toContain("<Stack gap={16} padding");
});

test("the code of a change has the line numbers of the file", async ({
  studio,
  page,
}) => {
  const { card } = parts(page);
  await studio.selectLayer(0);
  await polish(page);
  await page.locator('.overlay .mark-open[data-kind="removed"]').click();
  const line = source.split("\n").findIndex((l) => l.includes("One line")) + 1;
  await expect(
    card("Removed Text").locator('[data-kind="removed"] > span').first(),
  ).toHaveText(String(line));
});

test("a draft that is given up leaves the selection as it was", async ({
  studio,
  page,
}) => {
  const { in: button, box, marks, card } = parts(page);
  const last = studio.layers().filter({ hasText: "One line too many" });
  await last.click();
  await polish(page);
  // The agent has removed it.
  await expect(last).toHaveCount(0);
  await button("Discard").click();
  await expect(last).toHaveAttribute("aria-selected", "true");

  // The same without the agent's part, one change after the other.
  await polish(page);
  await expect(marks).toHaveCount(3);
  await page.locator('.overlay .mark-open[data-kind="removed"]').click();
  await card("Removed Text").getByRole("button", { name: "Take back" }).click();
  await expect(marks).toHaveCount(2);
  await expect(last).toHaveAttribute("aria-selected", "true");
  await page.locator('.overlay .mark-open[data-kind="added"]').click();
  await card("Added Divider")
    .getByRole("button", { name: "Take back" })
    .click();
  await expect(marks).toHaveCount(1);
  await expect(last).toHaveAttribute("aria-selected", "true");
  await expect(box.locator("header").first()).not.toContainText(
    "The whole screen",
  );
});

test("a layer that only moved can go back to its place", async ({
  studio,
  page,
}) => {
  const { in: button, marks, card } = parts(page);
  await studio.selectLayer(0);
  await polish(page);
  await studio.layers().filter({ hasText: "Designer" }).click();
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+BracketLeft");
  await expect(marks).toHaveCount(4);
  await page.locator('.overlay .mark-open[data-kind="moved"]').click();
  await page
    .getByRole("group", { name: /^Moved Text/ })
    .getByRole("button", { name: "Take back" })
    .click();
  await expect(marks).toHaveCount(3);
  await expect(card("Changed Stack")).toHaveCount(0);
  await button("Save").click();
  await expect
    .poll(() => studio.read())
    .toMatch(/Lin Park<\/Text>\s*<Text variant="muted">Designer/);
});

test("a container around a layer is the only change, and can go again", async ({
  studio,
  page,
}) => {
  const { in: button, marks, card } = parts(page);
  await studio.selectLayer(0);
  await polish(page);
  await studio.layers().filter({ hasText: "Designer" }).click();
  await page.locator(".viewport").focus();
  await page.keyboard.press("Control+g");
  await expect(marks).toHaveCount(4);
  await page.locator('.overlay .mark-open[data-kind="wrapped"]').click();
  const wrapped = card("Wrapped in Stack");
  // What is inside is not new.
  await expect(wrapped).not.toContainText("Designer");
  await wrapped.getByRole("button", { name: "Take back" }).click();
  await expect(marks).toHaveCount(3);
  await button("Save").click();
  await expect
    .poll(() => studio.read())
    .toMatch(/Lin Park<\/Text>\s*<Text variant="muted">Designer/);
});

for (const [name, size] of [
  ["low", { width: 1280, height: 420 }],
  ["narrow", { width: 900, height: 560 }],
] as const)
  test(`the box covers nothing that is selected in a ${name} window`, async ({
    studio,
    page,
  }) => {
    const { box, field } = parts(page);
    await page.setViewportSize(size);
    for (const index of [0, 1, 4]) {
      await studio.selectLayer(index);
      await page.keyboard.press("Control+k");
      await expect(field).toBeFocused();
      const covers = async () => {
        const a = (await box.boundingBox())!;
        const b = (await page
          .locator(".overlay > .selection")
          .first()
          .boundingBox())!;
        return (
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height
        );
      };
      await expect.poll(covers).toBe(false);
      await expect(box).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Escape");
      await expect(box).toHaveCount(0);
    }
  });

test("the box has the keyboard at once, also if the page is slow", async ({
  studio,
  page,
}) => {
  const { box, field } = parts(page);
  await studio.selectLayer(1);
  // What the page puts off comes long after the next key.
  await page.evaluate(() => {
    const { setTimeout: real } = window;
    window.setTimeout = ((run: () => void, ms = 0) =>
      real(run, ms + 1000)) as typeof setTimeout;
  });
  await page.keyboard.press("Control+k");
  await page.keyboard.press("p");
  await expect(field).toHaveValue("p");
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(studio.layers().nth(1)).toHaveAttribute("aria-selected", "true");
});

/** What the edit server tells comes later than its answers and than what the agent says. */
async function delayEvents(studio: Studio, delay: number) {
  const { page } = studio;
  await page.routeWebSocket(/\/v1\/events$/, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((data) => void setTimeout(() => socket.send(data), delay));
  });
  await page.reload();
  await studio.loaded();
}

test("a change can be taken back right after another one", async ({
  studio,
  page,
}) => {
  await delayEvents(studio, 500);
  const { marks, card } = parts(page);
  await studio.selectLayer(0);
  await polish(page);
  await expect(marks).toHaveCount(3);
  for (const [kind, name, left] of [
    ["removed", "Removed Text", 2],
    ["changed", "Changed Stack", 1],
  ] as const) {
    await page.locator(`.overlay .mark-open[data-kind="${kind}"]`).click();
    await card(name).getByRole("button", { name: "Take back" }).click();
    await expect(marks).toHaveCount(left);
  }
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the next change stays open when the last one was taken back late", async ({
  studio,
  page,
}) => {
  const { marks, card } = parts(page);
  await studio.selectLayer(0);
  await polish(page);
  await expect(marks).toHaveCount(3);
  // The canvas has the new version before the answer to the edit is here.
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  let edits = 0;
  await page.route(/\/v1\/rpc$/, async (route) => {
    const { op } = route.request().postDataJSON();
    if (op !== "task.amend" || edits++) return route.continue();
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  });
  const back = (name: string) =>
    card(name).getByRole("button", { name: "Take back" });
  const open = (kind: string) =>
    page.locator(`.overlay .mark-open[data-kind="${kind}"]`).click();
  await open("removed");
  await back("Removed Text").click();
  await expect(marks).toHaveCount(2);
  await open("changed");
  const button = (await back("Changed Stack").elementHandle())!;
  const late = page.waitForResponse((r) =>
    (r.request().postData() ?? "").includes("task.amend"),
  );
  answer();
  await (await late).finished();
  // The page has read the answer and drawn what follows from it.
  await page.evaluate(async () => {
    for (let n = 0; n < 10; n++) await new Promise(requestAnimationFrame);
  });
  expect(await button.evaluate((node) => node.isConnected)).toBe(true);
  await button.click();
  await expect(marks).toHaveCount(1);
});

test("a draft without any change left has nothing to save, and is the file as it was", async ({
  studio,
  page,
}) => {
  const { in: button, marks, card } = parts(page);
  await studio.selectLayer(0);
  await polish(page);
  for (const [kind, name, left] of [
    ["removed", "Removed Text", 2],
    ["added", "Added Divider", 1],
    ["changed", "Changed Stack", 0],
  ] as const) {
    await page.locator(`.overlay .mark-open[data-kind="${kind}"]`).click();
    await card(name).getByRole("button", { name: "Take back" }).click();
    await expect(marks).toHaveCount(left);
  }
  await expect(button("Save")).toHaveCount(0);
  await expect(button("Discard")).toBeVisible();
  await page.reload();
  await studio.loaded();
  await page.getByRole("tab", { name: "Assistant" }).click();
  await expect(page.getByText("Nothing left to save").first()).toBeVisible();
  const review = page.getByRole("region", { name: "Ready for you to review" });
  await expect(review.getByRole("button", { name: "Discard" })).toBeVisible();
  // Neither here nor above the canvas.
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toHaveCount(0);
  // One change by hand is something to save again, and the only one.
  await page.getByRole("region", { name: "Canvas" }).focus();
  await page.keyboard.press("Control+z");
  await save.first().click();
  await studio.saved(source.replace("gap={16}", "gap={20}"));
});

test("Discard closes a draft without any change left", async ({
  studio,
  page,
}) => {
  const { box, in: button, marks, card, banner } = parts(page);
  await studio.selectLayer(0);
  await polish(page);
  for (const [kind, name, left] of [
    ["removed", "Removed Text", 2],
    ["added", "Added Divider", 1],
    ["changed", "Changed Stack", 0],
  ] as const) {
    await page.locator(`.overlay .mark-open[data-kind="${kind}"]`).click();
    await card(name).getByRole("button", { name: "Take back" }).click();
    await expect(marks).toHaveCount(left);
  }
  await expect(box).toContainText("Nothing left to save");
  await button("Discard").click();
  await expect(box).toHaveCount(0);
  await expect(banner).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Saved changes" }),
  ).toBeVisible();
  await expect(page.locator(".history-entry")).toHaveCount(0);
  await studio.saved(source);
});

test("an open change stays while the draft goes on, and says when it is gone", async ({
  studio,
  page,
}) => {
  const { marks, card } = parts(page);
  await studio.selectLayer(0);
  await polish(page);
  await expect(marks).toHaveCount(3);
  await page.locator('.overlay .mark-open[data-kind="removed"]').click();
  await card("Removed Text").getByRole("button", { name: "Take back" }).click();
  await expect(marks).toHaveCount(2);
  await expect(card("Removed Text")).toHaveCount(0);
  await page.locator('.overlay .mark-open[data-kind="added"]').click();
  const back = card("Added Divider").getByRole("button", { name: "Take back" });
  const button = (await back.elementHandle())!;
  // The text goes again, and the line behind it gets another ID.
  await page.locator(".viewport").press("Control+z");
  await expect(marks).toHaveCount(3);
  await expect(back).toBeVisible();
  // It is the same button, which a pointer can be on.
  expect(await button.evaluate((node) => node.isConnected)).toBe(true);

  await studio.layers().filter({ hasText: "Divider" }).click();
  await page.keyboard.press("Delete");
  await expect(card("Added Divider")).toHaveCount(0);
  await expect(page.locator(".studio-status")).toContainText(
    "“Added Divider” was closed. The draft no longer has this change.",
  );
  await shoot(page, "gone-change");
});

/** Clicks Save in the page at the very moment at which it can be. */
const saveAtOnce = (page: Page, where: string) =>
  page.evaluate((where) => {
    const look = () => {
      const save = [...document.querySelectorAll(`${where} button`)].find(
        (b) => b.textContent === "Save",
      ) as HTMLButtonElement | undefined;
      if (!save || save.disabled) return;
      seen.disconnect();
      save.click();
    };
    const seen = new MutationObserver(look);
    seen.observe(document.body, { subtree: true, childList: true });
    look();
  }, where);

test("a draft can be saved at the moment it is finished", async ({
  studio,
  page,
}) => {
  await delayEvents(studio, 300);
  const { box, field } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+k");
  await field.fill("Make the gap larger");
  await field.press("Enter");
  await expect(box).toHaveAttribute("data-phase", "working");
  await saveAtOnce(page, ".ask-decide");
  const first = source.replace("gap={16}", "gap={24}");
  await expect.poll(studio.read, { timeout: 20_000 }).toBe(first);
  // The box goes away once Studio knows that, too.
  await expect(box).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);

  // The panel does the same when the agent goes on with a draft that waited.
  const input = page.getByRole("textbox", { name: "Request" });
  const review = page.getByRole("region", { name: "Ready for you to review" });
  await page.keyboard.press("Control+j");
  await expect(input).toBeVisible();
  // The first draft is there until Studio knows that it was saved.
  await expect(review).toHaveCount(0);
  await input.fill("Change the title to Mina");
  await input.press("Enter");
  // As long as the agent can be stopped, its draft is not the last one.
  const early = await page.evaluateHandle(() => {
    const seen = { count: 0 };
    new MutationObserver(() => {
      if (document.querySelector(".review-bar"))
        seen.count += document.querySelectorAll(".composer-stop").length;
    }).observe(document.body, { subtree: true, childList: true });
    return seen;
  });
  await expect(review).toBeVisible({ timeout: 20_000 });
  expect(await early.evaluate((seen) => seen.count)).toBe(0);
  await input.fill("Make the gap larger");
  await input.press("Enter");
  await expect(review).toHaveCount(0);
  await saveAtOnce(page, ".review-bar");
  await expect
    .poll(studio.read, { timeout: 20_000 })
    .toBe(first.replace("Lin Park", "Mina").replace("gap={24}", "gap={32}"));
  await expect(page.getByRole("alert")).toHaveCount(0);
});
