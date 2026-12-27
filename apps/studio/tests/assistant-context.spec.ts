import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { expect, slowEvents, test } from "./studio";

const source = `import { Stack, Text, Box } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack gap={16} padding={24} width={280} background="#0000ff">
      <Text>Lin Park</Text>
      <Text>Designer</Text>
      <Box width={100} height={40} background="#ff0000" />
    </Stack>
  );
}
`;
test.use({ source, agent: "scripted" });

const parts = (page: Page) => ({
  input: page.getByRole("textbox", { name: "Request" }),
  chat: page.getByRole("log", { name: "Conversation" }),
  dock: page.getByRole("region", { name: "Ready for you to review" }),
  about: page.getByRole("group", { name: "About" }),
  options: page.getByRole("listbox", { name: "Layers and files" }),
  button: (name: string) => page.getByRole("button", { name, exact: true }),
});
async function ask(page: Page, prompt: string) {
  const { input } = parts(page);
  if (!(await input.isVisible())) await page.keyboard.press("Control+j");
  await input.fill(prompt);
  await input.press("Enter");
}
/** The size of a picture in the chat, and the color at places given as parts of it. */
const pixels = (page: Page, name: RegExp, at: [number, number][]) =>
  page
    .getByRole("img", { name })
    .last()
    .evaluate(async (node, at) => {
      const image = node as HTMLImageElement;
      await image.decode();
      const { naturalWidth: width, naturalHeight: height } = image;
      const canvas = document.createElement("canvas");
      Object.assign(canvas, { width, height });
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const colors = at.map(([x, y]) =>
        [...context.getImageData(x, y, 1, 1).data.slice(0, 3)].join(),
      );
      return { width, height, colors };
    }, at);
/** A PNG file of one color, as another program would put it on the clipboard. */
async function drop(page: Page, how: "paste" | "drop", name: string) {
  const { input } = parts(page);
  await input.evaluate(
    async (node, { how, name }) => {
      const canvas = document.createElement("canvas");
      Object.assign(canvas, { width: 2000, height: 1000 });
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#00ff00";
      context.fillRect(0, 0, 2000, 1000);
      const blob = await new Promise<Blob>((r) =>
        canvas.toBlob((b) => r(b!), "image/png"),
      );
      const data = new DataTransfer();
      data.items.add(new File([blob], name, { type: "image/png" }));
      const init = { bubbles: true, cancelable: true };
      node.dispatchEvent(
        how === "paste"
          ? new ClipboardEvent("paste", { ...init, clipboardData: data })
          : new DragEvent("drop", { ...init, dataTransfer: data }),
      );
    },
    { how, name },
  );
}

test("the agent looks at the screen, at another width and at one layer", async ({
  studio,
  page,
}) => {
  const { chat } = parts(page);
  await studio.selectLayer(3);
  await ask(page, "Take a screenshot at 640");
  await expect(chat).toContainText("a frame that is 640px wide");
  const screen = await pixels(page, /Looked at/, [
    [5, 5],
    [30, 115],
    [400, 20],
  ]);
  expect(screen.width).toBe(640);
  // The layout of the canvas is not involved. The page behind the card is not blue.
  expect(screen.colors.slice(0, 2)).toEqual(["0,0,255", "255,0,0"]);
  expect(screen.colors[2]).not.toBe("0,0,255");
  await expect(studio.screen().locator("body")).toHaveCount(1);

  await ask(page, "Look at this");
  await expect(chat.getByRole("img", { name: /Looked at/ })).toHaveCount(2);
  const layer = await pixels(page, /Looked at/, [
    [4, 30],
    [66, 36],
  ]);
  // The box with a margin of 16 pixels.
  expect(layer.colors).toEqual(["0,0,255", "255,0,0"]);
  expect(layer.width).toBe(132);
  // Lines of text end between two pixels.
  expect(layer.height - 72).toBeLessThanOrEqual(1);
  expect(studio.read()).toBe(source);
});

test("pictures are pasted and dropped, and go to the agent", async ({
  studio,
  page,
}) => {
  expect(studio.read()).toBe(source);
  const { input, chat, button } = parts(page);
  await page.keyboard.press("Control+j");
  await input.focus();
  await drop(page, "paste", "one.png");
  const attached = page.getByRole("list", { name: "Attached pictures" });
  await expect(attached.getByRole("img")).toHaveCount(1);
  await drop(page, "drop", "two.png");
  await expect(attached.getByRole("img")).toHaveCount(2);
  await button("Remove picture 1").click();
  await expect(attached.getByRole("img")).toHaveCount(1);
  await ask(page, "What is this?");
  await expect(attached).toHaveCount(0);
  await expect(chat).toContainText("I got image/png, but I am a script");
  // A model looks at 1568 pixels at most.
  expect(await pixels(page, /Attached picture 1/, [[9, 9]])).toEqual({
    width: 1568,
    height: 784,
    colors: ["0,255,0"],
  });
  // It is still there when the conversation is opened again.
  await page.reload();
  await expect(chat).toContainText("What is this?", { timeout: 20_000 });
  expect((await pixels(page, /Attached picture 1/, [[9, 9]])).width).toBe(1568);
});

test("a file that may change is called that, also on a slow connection", async ({
  studio,
  page,
}) => {
  // What the edit server tells comes later than its answers.
  await page.routeWebSocket(/\/v1\/events$/, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((data) => void setTimeout(() => socket.send(data), 1000));
  });
  await page.reload();
  await studio.loaded();
  const { input, options, chat, button } = parts(page);
  await studio.selectLayer(1);
  await page.keyboard.press("Control+j");
  await input.pressSequentially("Look at @detail");
  await expect(options.getByRole("option").first()).toContainText("detail.tsx");
  await input.press("Tab");
  await button("The agent may change detail.tsx").click();
  await input.fill("Use the same gap everywhere");
  await input.press("Enter");
  await expect(chat).toContainText("detail.tsx (may change)");
  await expect(chat).toContainText("The gap is 28px in", { timeout: 20_000 });
  await page
    .getByRole("region", { name: "Ready for you to review" })
    .getByRole("button", { name: "Discard" })
    .click();
  await expect(chat).toContainText("Discarded");
});

test("layers and files are named with @, and a file can be opened to changes", async ({
  studio,
  page,
}) => {
  // Only discarded, because this file is not a copy.
  const other = resolve("apps/studio/fixtures/detail.tsx");
  const before = readFileSync(other, "utf8");
  const { input, about, options, dock, chat, button } = parts(page);
  // Every selected layer is part of the request.
  await studio.selectLayer(1);
  await studio
    .layers()
    .nth(2)
    .click({ modifiers: ["ControlOrMeta"] });
  await page.keyboard.press("Control+j");
  const remove = about.getByRole("button", { name: /^Remove/ });
  await expect(remove).toHaveCount(2);
  await remove.first().click();
  await expect(remove).toHaveCount(1);

  await input.pressSequentially("Like @Lin");
  await expect(options.getByRole("option").first()).toContainText("Lin Park");
  await input.press("Enter");
  await expect(input).toHaveValue("Like @Lin Park ");
  await input.pressSequentially("in @detail");
  await expect(options.getByRole("option").first()).toContainText("detail.tsx");
  await input.press("Tab");
  await expect(input).toHaveValue("Like @Lin Park in @detail.tsx ");
  const access = button("The agent may change detail.tsx");
  await expect(access).toHaveAttribute("aria-pressed", "false");
  await access.click();
  await expect(access).toHaveAttribute("aria-pressed", "true");

  await input.fill("Use the same gap everywhere");
  await input.press("Enter");
  await expect(chat).toContainText("The gap is 28px in");
  await expect(chat).toContainText("detail.tsx (may change)");
  await expect(dock).toContainText(/Draft in \S+\.tsx, \S+\.tsx/);
  await button("Compare").click();
  const files = page.getByRole("navigation", { name: "Changed files" });
  await expect(files.getByRole("button")).toHaveCount(2);
  await files.getByRole("button", { name: "detail.tsx" }).click();
  await expect(
    page.getByRole("group", { name: /^Changes in .*detail\.tsx$/ }),
  ).toContainText("gap={28}");
  await button("Close changes").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await dock.getByRole("button", { name: "Discard" }).click();
  await expect(dock).toHaveCount(0);
  await expect(chat).toContainText("Discarded");
  expect(studio.read()).toBe(source);
  expect(readFileSync(other, "utf8")).toBe(before);
});

test("typing goes on behind a name, also before the next frame", async ({
  studio,
  page,
}) => {
  const { input, options } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+j");
  await input.fill("Like  here");
  await input.press("Home");
  for (let i = 0; i < 5; i++) await input.press("ArrowRight");
  await input.pressSequentially("@Lin");
  await expect(options.getByRole("option").first()).toContainText("Lin Park");
  // A busy page draws late.
  await page.evaluate(() => {
    const { requestAnimationFrame } = window;
    window.requestAnimationFrame = (f) =>
      window.setTimeout(() => requestAnimationFrame(f), 500);
  });
  await input.press("Enter");
  await input.pressSequentially("in");
  await page.waitForTimeout(700);
  await input.pressSequentially(" a row");
  await expect(input).toHaveValue("Like @Lin Park in a row here");
});

test("the last message can be changed, and earlier conversations come back", async ({
  studio,
  page,
}) => {
  const { input, chat, dock, button } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+j");
  await expect(page.getByRole("list", { name: "Suggestions" })).toContainText(
    "Make this section more compact",
  );
  await ask(page, "Change the title to Mina");
  await expect(dock).toBeVisible();
  await expect(chat).toContainText("tokens");
  await button("Change this message").click();
  await expect(input).toHaveValue("Change the title to Mina");
  await input.fill("Change the title to Noa");
  await input.press("Enter");
  await expect(chat).toContainText("The title says “Noa” now.");
  await expect(chat).not.toContainText("Mina");
  await dock.getByRole("button", { name: "Save" }).click();
  await studio.saved(source.replace("Lin Park", "Noa"));
  // What is saved is undone, and not asked for again.
  await expect(button("Change this message")).toHaveCount(0);
  await chat.getByRole("button", { name: "Undo this change" }).click();
  await studio.saved(source);

  await button("New chat").click();
  await ask(page, "Hello");
  await expect(chat).toContainText("I am a script");
  await button("Conversations").click();
  const list = page.getByRole("list", { name: "Conversations" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  // Two requests can begin with the same words.
  await list.getByRole("listitem").filter({ hasText: "Hello" }).hover();
  await button("Rename “Hello”").click();
  const title = page.getByRole("textbox", { name: "Title of “Hello”" });
  await expect(title).toBeFocused();
  await title.fill("Nothing");
  await title.press("Escape");
  await expect(list).toContainText("Hello");
  await list.getByRole("button", { name: /^Hello/ }).press("F2");
  await title.fill("Greeting");
  await title.press("Enter");
  await expect(list).toContainText("Greeting");
  await expect(list).not.toContainText("Hello");
  await list.getByRole("button", { name: /^Change the title/ }).click();
  await expect(chat).toContainText("The title says “Noa” now.");
  await button("Conversations").click();
  await list.getByRole("listitem").filter({ hasText: "Greeting" }).hover();
  await button("Delete “Greeting”").click();
  await button("Delete").click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
});

test("the list notices when the agent is done with a conversation", async ({
  studio,
  page,
}) => {
  const { chat, button } = parts(page);
  await studio.selectLayer(0);
  await page.keyboard.press("Control+j");
  // The agent works until it is told to end.
  await page.evaluate(() => {
    let working = true;
    addEventListener("done", () => (working = false));
    const { fetch } = window;
    window.fetch = async (input, init) => {
      const response = await fetch(input, init);
      const list = String(input).endsWith("/chats") && !init?.body;
      if (!list || !working) return response;
      const { chats } = await response.json();
      return Response.json({
        chats: chats.map((c: object) => ({ ...c, running: true })),
      });
    };
  });
  await ask(page, "Hello");
  await expect(chat).toContainText("I am a script");
  await button("Conversations").click();
  const list = page.getByRole("list", { name: "Conversations" });
  await expect(list).toContainText("Working");
  await expect(button("Delete “Hello”")).toBeDisabled();
  await page.evaluate(() => dispatchEvent(new Event("done")));
  await expect(button("Delete “Hello”")).toBeEnabled();
  await expect(list).not.toContainText("Working");
});

test.describe("a layer with a name", () => {
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";

export default function Plans() {
  return (
    <Stack>
      <Text>Starter</Text>
      <Text>Start free</Text>
      <Stack data-nox-name="Starter plan">
        <Text>Free</Text>
      </Stack>
    </Stack>
  );
}
`,
  });
  test("comes before texts that say the same", async ({ studio, page }) => {
    await expect(studio.layers()).toHaveCount(5);
    const { input, options } = parts(page);
    await page.keyboard.press("Control+j");
    await input.pressSequentially("Like @Start");
    await expect(options.getByRole("option").first()).toContainText(
      "Starter plan",
    );
    await input.press("Enter");
    await expect(input).toHaveValue("Like @Starter plan ");
  });
});

test("a request knows what was done a moment ago, also if the page hears of it late", async ({
  studio,
  page,
}) => {
  await slowEvents(page, 700);
  await page.reload();
  await studio.loaded();
  const { input, options, dock, chat, button } = parts(page);
  await studio.selectLayer(1);
  await page.keyboard.press("Control+j");
  await input.pressSequentially("Like @detail");
  await expect(options.getByRole("option").first()).toContainText("detail.tsx");
  await input.press("Tab");
  await button("The agent may change detail.tsx").click();
  await input.fill("Change the title to Mina");
  await input.press("Enter");
  // The file was opened for the request.
  await expect(chat).toContainText("detail.tsx (may change)");
  await expect(chat).toContainText("The title says “Mina” now.");
  await expect(dock).toBeVisible();
  // The agent discards its draft, and the next one is about the same file.
  await button("Change this message").click();
  await input.fill("Change the title to Noa");
  await input.press("Enter");
  await expect(chat).toContainText("The title says “Noa” now.");
  await dock.getByRole("button", { name: "Discard" }).click();
  await expect(dock).toHaveCount(0);
  expect(studio.read()).toBe(source);
});
