import type { Page } from "@playwright/test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { expect, test, type Studio } from "./studio";

// The browser logs what it blocks.
test.use({ logs: /403|ERR_FAILED|blocked by CORS|^Framing|^Unsafe attempt/ });
/** Fails if this page was loaded again since the call. */
async function stays(page: Page) {
  await page.evaluate(() => Object.assign(window, { stayed: true }));
  return async () => {
    expect(await page.evaluate(() => "stayed" in window)).toBe(true);
    await expect(page.getByRole("toolbar", { name: "Studio" })).toBeVisible();
  };
}
const frameOf = async (studio: Studio) =>
  (await (await studio.node(0).elementHandle())!.ownerFrame())!;
const within = (
  inner: { x: number; y: number; width: number; height: number },
  outer: typeof inner,
) => {
  expect(inner.x).toBeGreaterThanOrEqual(outer.x - 1);
  expect(inner.y).toBeGreaterThanOrEqual(outer.y - 1);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + 1);
  expect(inner.y + inner.height).toBeLessThanOrEqual(
    outer.y + outer.height + 1,
  );
};

test.describe("styles", () => {
  test.use({
    source: `import { Stack, Button } from "@lesomnus/nox";
export default () => <Stack padding={20}>
  <style>{"button { color: rgb(255, 0, 0) !important; font-size: 40px !important } * { letter-spacing: 3px }"}</style>
  <Button type="button">Red</Button>
  <p className="viewport overlay">Plain</p>
</Stack>;
`,
  });
  test("of the app and of Studio do not reach each other", async ({
    studio,
    page,
  }) => {
    const button = studio.screen().getByText("Red", { exact: true });
    await expect(button).toHaveCSS("color", "rgb(255, 0, 0)");
    const insert = page
      .getByRole("toolbar", { name: "Studio" })
      .getByRole("button", { name: "Insert" });
    await expect(insert).not.toHaveCSS("color", "rgb(255, 0, 0)");
    await expect(insert).not.toHaveCSS("font-size", "40px");
    await expect(insert).toHaveCSS("letter-spacing", "normal");
    // Class names that Studio uses for itself.
    const plain = studio.screen().getByText("Plain");
    await expect(plain).toHaveCSS("position", "static");
    await expect(plain).toHaveCSS("overflow", "visible");
  });
});

test.describe("the viewport", () => {
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";
export default () => <Stack padding={20}>
  <style>{"@media (width < 400px) { #note { color: rgb(1, 2, 3) } }"}</style>
  <Text id="note">Page</Text>
  <div id="cover" style={{ position: "fixed", inset: 0, background: "#00f3" }} />
</Stack>;
`,
  });
  test("of a fixed element and of media queries is the frame", async ({
    studio,
    page,
  }) => {
    const art = page.locator(".art");
    const cover = studio.screen().locator("#cover");
    const outer = (await art.boundingBox())!;
    const inner = await studio.box(cover);
    within(inner, outer);
    expect(inner.width).toBeCloseTo(outer.width, 0);
    expect(inner.height).toBeCloseTo(outer.height, 0);
    const note = studio.screen().locator("#note");
    await expect(note).not.toHaveCSS("color", "rgb(1, 2, 3)");
    await page
      .getByRole("toolbar", { name: "Studio" })
      .getByRole("radio", { name: "320" })
      .check();
    await expect(note).toHaveCSS("color", "rgb(1, 2, 3)");
    expect(await cover.evaluate(() => innerWidth)).toBe(320);
  });

  test("keeps its height when a page wants more than all of it", async ({
    studio,
    page,
  }) => {
    await studio.writeOutside(`import { Stack, Text } from "@lesomnus/nox";
export default () => <Stack>
  <div style={{ height: "100vh" }} />
  <Text>Below the fold</Text>
</Stack>;
`);
    const text = studio.screen().getByText("Below the fold");
    await expect(text).toHaveCount(1);
    const art = page.locator(".art");
    await expect(art).toHaveCSS("height", "800px");
    await page.keyboard.press("Shift+Digit1");
    // The wheel scrolls the page first.
    const view = await page.locator(".world").getAttribute("style");
    await studio.hover(page.locator(".art"));
    await page.mouse.wheel(0, 200);
    await expect
      .poll(async () => {
        const box = await studio.box(text);
        const frame = (await art.boundingBox())!;
        return box.y + box.height <= frame.y + frame.height + 1;
      })
      .toBe(true);
    expect(await page.locator(".world").getAttribute("style")).toBe(view);
    await studio.click(text);
    await expect(studio.selection()).toHaveAttribute("data-layer", "Text");
    const marked = (await studio.selection().boundingBox())!;
    expect(marked.y).toBeCloseTo((await studio.box(text)).y, 0);
  });
});

test.describe("a below rule", () => {
  const source = `import { Grid, Text } from "@lesomnus/nox";
export default () => <Grid columns={2} below={{ width: 480, columns: 1 }}>
  <Text>A</Text>
  <Text>B</Text>
</Grid>;
`;
  test.use({ source });
  test("follows the width of its own frame", async ({ studio, page }) => {
    await page
      .getByRole("toolbar", { name: "Studio" })
      .getByRole("button", { name: "Compare widths" })
      .click();
    await expect(page.locator(".art")).toHaveCount(3);
    await studio.loaded();
    for (const [frame, columns] of [
      "320px",
      "240px 240px",
      "480px 480px",
    ].entries())
      await expect(studio.node(0, frame)).toHaveCSS(
        "grid-template-columns",
        columns,
      );
    expect(studio.read()).toBe(source);
  });
});

const overlays = `import { useState } from "react";
import { Button, Dialog, DialogBody, DialogTitle, Stack, Text, ValueMenu } from "@lesomnus/nox";
export default function Overlays() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("a");
  return <Stack gap={12} padding={24}>
    <Button type="button" onClick={() => setOpen(true)}>Open</Button>
    <ValueMenu label="Letter" value={value} onChange={setValue} options={[{ value: "a", label: "First letter" }, { value: "b", label: "Second letter" }]} />
    <Dialog open={open} onClose={() => setOpen(false)}>
      <DialogTitle>Invite</DialogTitle>
      <DialogBody><Text>Who joins the team?</Text></DialogBody>
    </Dialog>
  </Stack>;
}
`;
test.describe("overlays of the app", () => {
  test.use({ source: overlays });

  test("a closed dialog can be shown, selected and edited", async ({
    studio,
    page,
  }) => {
    const dialog = studio.screen().getByRole("dialog", { includeHidden: true });
    const text = studio.screen().getByText("Who joins the team?");
    await expect(text).not.toBeVisible();
    const show = page.getByRole("button", {
      name: "Show Dialog while designing",
    });
    await expect(show).toHaveAttribute("aria-pressed", "false");
    await show.click();
    await expect(show).toHaveAttribute("aria-pressed", "true");
    await expect(text).toBeVisible();
    // The keyboard stays with Studio, although a dialog takes the focus when it opens.
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe(
      "IFRAME",
    );
    const art = page.locator(".art");
    await expect(art).toHaveCSS("height", "800px");
    await expect(dialog).toHaveCSS("opacity", "1");
    within(await studio.box(dialog), (await art.boundingBox())!);

    // The text is visible before it is at its place, and two boxes are read one after another.
    await expect
      .poll(() =>
        text.evaluate(
          ({ ownerDocument }) =>
            ownerDocument
              .getAnimations()
              .filter((a) => a.playState === "running").length,
        ),
      )
      .toBe(0);

    await studio.click(text, { modifiers: ["ControlOrMeta"] });
    await expect(studio.selection()).toHaveAttribute("data-layer", "Text");
    const marked = (await studio.selection().boundingBox())!;
    const box = await studio.box(text);
    for (const side of ["x", "y", "width", "height"] as const)
      expect(marked[side]).toBeCloseTo(box[side], 0);
    const content = page.getByRole("textbox", { name: "Text", exact: true });
    await content.fill("Who else joins?");
    await content.press("Enter");
    const edited = overlays.replace("Who joins the team?", "Who else joins?");
    await studio.saved(edited);
    // It stays open while the file changes, and the file says nothing about that.
    await expect(studio.screen().getByText("Who else joins?")).toBeVisible();
    await expect(show).toHaveAttribute("aria-pressed", "true");

    // The app decides again in Preview, and after the button is pressed once more.
    await page.keyboard.press("Control+e");
    await expect(dialog).not.toBeVisible();
    await page.keyboard.press("Control+e");
    await expect(dialog).toBeVisible();
    await show.click();
    await expect(dialog).not.toBeVisible();
    expect(studio.read()).toBe(edited);
  });

  test("a menu can be shown too", async ({ studio, page }) => {
    const option = studio.screen().getByText("Second letter");
    await expect(option).toHaveCount(0);
    const show = page.getByRole("button", {
      name: "Show ValueMenu while designing",
    });
    await show.click();
    await expect(option).toBeVisible();
    // The size of the window closes a menu.
    await page
      .getByRole("toolbar", { name: "Studio" })
      .getByRole("radio", { name: "320" })
      .check();
    await expect(option).toBeVisible();
    await show.click();
    await expect(option).toHaveCount(0);
    expect(studio.read()).toBe(overlays);
  });

  test("a dialog that the app opens leaves Studio usable", async ({
    studio,
    page,
  }) => {
    await page.keyboard.press("p");
    await studio.screen().getByRole("button", { name: "Open" }).click();
    const dialog = studio.screen().getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveCSS("opacity", "1");
    within(
      await studio.box(dialog),
      (await page.locator(".art").boundingBox())!,
    );
    await page.getByRole("radio", { name: "Design" }).check();
    await studio.selectLayer(1);
    await expect(studio.selection()).toHaveAttribute("data-layer", "Button");
  });
});

test.describe("navigation of the app", () => {
  const source = `import { Stack } from "@lesomnus/nox";
export default () => <Stack gap={12} padding={24}>
  <a href="/settings?tab=team">Settings</a>
  <a href="https://nox.invalid/docs">Docs</a>
  <a href="https://nox.invalid/new" target="_blank">New tab</a>
  <a href="https://nox.invalid/top" target="_top">Top</a>
  <a href="#part">Part</a>
  <form action="/search"><button>Search</button></form>
  <button type="button" onClick={() => { location.href = "/code"; }}>Code</button>
  <button type="button" onClick={() => { window.open("https://nox.invalid/popup"); }}>Popup</button>
  <button type="button" onClick={() => { try { top!.location.href = "https://nox.invalid/away"; } catch {} }}>Break out</button>
  <button type="button" onClick={() => history.back()}>Back</button>
</Stack>;
`;
  test.use({ source });
  test("leaves Studio loaded and is reported", async ({ studio, page }) => {
    const unchanged = await stays(page);
    await page.keyboard.press("p");
    const screen = studio.screen();
    const notice = page.locator(".away-notice");
    for (const [name, url] of [
      ["Settings", "/settings?tab=team"],
      ["Docs", "https://nox.invalid/docs"],
      ["New tab", "https://nox.invalid/new"],
      ["Top", "https://nox.invalid/top"],
      ["Search", "/search?"],
      ["Code", "/code"],
      ["Popup", "https://nox.invalid/popup"],
    ]) {
      await screen.getByText(name, { exact: true }).click();
      await expect(notice.locator("code")).toHaveText(url);
      await notice.getByRole("button", { name: "Dismiss" }).click();
      await expect(notice).toHaveCount(0);
    }
    for (const name of ["Part", "Break out", "Back"])
      await screen.getByText(name, { exact: true }).click();
    await page.waitForTimeout(500);
    await expect(notice).toHaveCount(0);
    await expect(screen.getByText("Settings")).toBeVisible();
    await unchanged();
    expect(page.context().pages()).toHaveLength(1);
    expect(studio.read()).toBe(source);
  });
});

test.describe("without the help of a network policy", () => {
  test.use({ network: "open" });

  test("the screen's code reaches neither the session nor the edit server", async ({
    studio,
    page,
  }) => {
    const key = await page.evaluate(() =>
      sessionStorage.getItem("nox-studio-session"),
    );
    expect(key).toBeTruthy();
    const frame = await frameOf(studio);
    const { origin } = new URL(studio.url);
    const state = process.env.NOX_STUDIO_STATE_DIR!;
    const found = await frame.evaluate(
      async ({ origin, state }) => {
        const attempt = async (run: () => unknown) => {
          try {
            return JSON.stringify(await run()) ?? "nothing";
          } catch (e) {
            return `refused: ${(e as Error).name}`;
          }
        };
        const status = async (url: string, init?: RequestInit) =>
          (await fetch(url, init)).status;
        const connects = (url: string) =>
          new Promise((resolve) => {
            const socket = new WebSocket(url);
            socket.onopen = () => resolve("open");
            socket.onerror = () => resolve("closed");
          });
        const json = {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        };
        const { host } = new URL(origin);
        return {
          own: JSON.stringify([{ ...sessionStorage }, { ...localStorage }]),
          parentStorage: await attempt(() => parent.sessionStorage.length),
          parentDocument: await attempt(() => parent.document.title),
          ownServer: await attempt(() => status("/__nox/server/rpc", json)),
          ownSocket: await attempt(() =>
            connects(`ws://${location.host}/__nox/server/events`),
          ),
          ownScreens: await attempt(() => status("/__nox/screens", json)),
          ownAgent: await attempt(() => status("/__nox/agent/chats")),
          server: await attempt(() =>
            status(`${origin}/__nox/server/rpc`, json),
          ),
          socket: await attempt(() =>
            connects(`ws://${host}/__nox/server/events`),
          ),
          contact: await attempt(() => status(`/@fs${state}/agent.json`)),
        };
      },
      { origin, state },
    );
    expect(found.own).not.toContain(key);
    expect(found).toEqual({
      own: "[{},{}]",
      parentStorage: "refused: SecurityError",
      parentDocument: "refused: SecurityError",
      ownServer: "403",
      ownSocket: '"closed"',
      ownScreens: "403",
      ownAgent: "403",
      server: "refused: TypeError",
      socket: '"closed"',
      contact: "403",
    });
    // The page that runs the screen has no copy on Studio's own origin.
    const copy = await page.request.get(`${origin}/src/frame/frame.html`);
    expect(copy.status()).toBe(404);
  });

  test("only Studio can frame the screen, and nobody can frame Studio", async ({
    studio,
    page,
  }) => {
    const { origin, port } = new URL(studio.url);
    const studioPage = await page.request.get(origin);
    expect(studioPage.headers()).toMatchObject({
      "content-security-policy": "frame-ancestors 'self'",
      "x-frame-options": "SAMEORIGIN",
    });
    const screen = await page.request.get(origin, {
      headers: { host: `screen.localhost:${port}`, accept: "text/html" },
    });
    const policy = screen.headers()["content-security-policy"];
    expect(policy).toContain(`frame-ancestors http://127.0.0.1:${port}`);
    expect(policy).not.toContain("*");
    // A page of another origin gets an error in place of Studio.
    const frame = await frameOf(studio);
    await frame.evaluate((url) => {
      const iframe = document.createElement("iframe");
      iframe.src = url;
      document.body.append(iframe);
    }, origin);
    await page.waitForTimeout(1000);
    const [inner] = frame.childFrames();
    expect(inner.url()).not.toBe(origin + "/");
  });
});

test.describe("the files", () => {
  test.use({
    files: { ".env": "KEY=very-hidden", "notes.txt": "of the project" },
    logs: /40[34]|500|Failed to reload|outside of the project/,
  });
  const leak = /very-hidden|root:x:|gitdir:|"token"/;
  let outside = "";
  test.beforeEach(() => {
    outside = mkdtempSync(join(tmpdir(), "nox-outside-"));
    writeFileSync(join(outside, "secret.txt"), "very-hidden");
    writeFileSync(join(outside, "secret.json"), '{ "key": "very-hidden" }');
  });
  test.afterEach(() => rmSync(outside, { recursive: true, force: true }));

  test("that a screen can read are those of the project", async ({
    studio,
    page,
  }) => {
    const { origin, port } = new URL(studio.url);
    const inside = dirname(studio.file);
    const up = "/..".repeat(20);
    const paths = [
      `/@fs${outside}/secret.txt`,
      `/@fs${inside}${up}${outside}/secret.txt`,
      `/@fs${inside}${up.replaceAll("..", "%2e%2e")}${outside}/secret.txt`,
      `/@fs/${outside}/secret.json`,
      `/@FS${outside}/secret.txt`,
      `/%40fs${outside}/secret.txt`,
      `/@fs/etc/passwd`,
      `/@fs${inside}/.env`,
      `/@fs${inside}/%2eenv`,
      `/@fs${inside}/state/agent.json`,
      `/@fs${resolve(".git")}`,
    ];
    const ends = ["", "?raw", "?import&raw", "?url", "?url&inline", "?raw??"];
    const frame = await frameOf(studio);
    const get = (url: string) =>
      frame.evaluate(async (url) => {
        const answer = await fetch(url);
        return { ok: answer.ok, text: await answer.text() };
      }, url);
    for (const path of paths)
      for (const end of ends) {
        const { text } = await get(path + end);
        expect(text, path + end).not.toMatch(leak);
        for (const host of [`127.0.0.1:${port}`, `screen.localhost:${port}`]) {
          const answer = await page.request.get(origin + path + end, {
            headers: { host },
          });
          expect(await answer.text(), path + end).not.toMatch(leak);
        }
      }
    expect((await get(`/@fs${inside}/notes.txt`)).text).toBe("of the project");
  });

  for (const [file, end] of [
    ["secret.txt", "?raw"],
    ["secret.txt", "?url"],
    ["secret.json", ""],
  ])
    test(`are not read by an import of ${file}${end} from somewhere else`, async ({
      studio,
    }) => {
      const path = join(outside, file);
      // Vite does not always write into the console that the import failed.
      const refused = studio.page.waitForResponse(
        (response) =>
          response.url().includes(file) && response.status() === 403,
      );
      studio.write(
        studio
          .read()
          .replace("import {Stack", `import secret from "${path}${end}";\n$&`) +
          `\nconsole.log(JSON.stringify(secret));\n`,
      );
      await refused;
      const frame = await frameOf(studio);
      // Vite serves what a module names, and the module above did.
      const texts = await frame.evaluate(
        (urls) =>
          Promise.all(urls.map((url) => fetch(url).then((a) => a.text()))),
        ["", "?raw", "?import&raw", "?import"].map((e) => `/@fs${path}${e}`),
      );
      expect(texts.join()).not.toMatch(leak);
    });
});

test("only a page of Studio can make Vite open an editor", async ({
  studio,
  page,
}) => {
  const { origin, port } = new URL(studio.url);
  // A file that does not exist, because Vite would start an editor for another one.
  const path = "/__open-in-editor?file=not-there.tsx";
  const ask = (url: string) =>
    fetch(url, { mode: "no-cors" }).then(
      (response) => response.status,
      () => 0,
    );
  expect(await page.evaluate(ask, path)).toBe(200);
  const frame = await frameOf(studio);
  for (const url of [path, path.replace("open", "OPEN")])
    expect(await frame.evaluate(ask, url)).toBe(403);
  const status = async (headers: Record<string, string>) =>
    (await page.request.get(origin + path, { headers })).status();
  // From another site, as an image or a link.
  for (const site of ["cross-site", "same-site", "none"])
    expect(await status({ "sec-fetch-site": site })).toBe(403);
  expect(await status({ origin: `http://screen.localhost:${port}` })).toBe(403);
  expect(await status({ origin: "https://example.com" })).toBe(403);
  expect(
    await status({ host: "example.com", "sec-fetch-site": "same-origin" }),
  ).toBe(403);
});

test("the canvas moves while the pointer is over the running app", async ({
  studio,
  page,
}) => {
  await page.keyboard.press("p");
  const art = page.locator(".art");
  const follow = studio.screen().getByRole("button");
  await follow.click();
  await expect(follow).toHaveText("Following");
  const before = (await art.boundingBox())!;
  await page.mouse.wheel(30, 40);
  await expect
    .poll(async () => (await art.boundingBox())!.y)
    .toBeCloseTo(before.y - 40, 0);
  // Drag with the middle button.
  const { x, y } = await studio.center(studio.node(0));
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(x + 30, y + 40, { steps: 5 });
  await page.mouse.up({ button: "middle" });
  await expect
    .poll(async () => (await art.boundingBox())!.x)
    .toBeCloseTo(before.x, 0);
  expect((await art.boundingBox())!.y).toBeCloseTo(before.y, 0);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -20);
  await page.keyboard.up("Control");
  await expect
    .poll(async () => (await art.boundingBox())!.width)
    .toBeGreaterThan(before.width + 10);
  await expect(follow).toHaveText("Following");
});

test("messages that the app makes up change nothing while designing", async ({
  studio,
}) => {
  await studio.selectLayer(3);
  const text = studio.read();
  const frame = await frameOf(studio);
  await frame.evaluate(() => {
    const send = (input: object) =>
      parent.postMessage({ nox: { type: "input", input } }, "*");
    const at = { x: 40, y: 40, button: 0, buttons: 1, pointerId: 1 };
    send({ kind: "pointerdown", ...at });
    send({ kind: "pointermove", ...at, y: 140 });
    send({ kind: "pointerup", ...at, y: 140, buttons: 0 });
    send({ kind: "keydown", key: "Delete", code: "Delete" });
    send({ kind: "keydown", key: "z", code: "KeyZ", ctrlKey: true });
  });
  await studio.page.waitForTimeout(500);
  await expect(studio.layers().nth(3)).toHaveAttribute("aria-selected", "true");
  await expect(studio.layers()).toHaveCount(5);
  expect(studio.read()).toBe(text);
});

test("an edit does not load the frame again", async ({ studio, page }) => {
  const frame = await frameOf(studio);
  await frame.evaluate(() => Object.assign(window, { stayed: true }));
  await studio.selectLayer(0);
  await studio.field("gap").fill("20");
  await studio.field("gap").press("Enter");
  await expect(page.locator(".save-state")).toContainText("Saved to");
  await expect(studio.node(0)).toHaveCSS("gap", "20px");
  expect(await frame.evaluate(() => "stayed" in window)).toBe(true);
});

test.describe("an element on its way to another place", () => {
  test.use({
    source: `import { Stack, Text } from "@lesomnus/nox";
const css = "@keyframes slide { from { translate: 0 } to { translate: 0 400px } }";
export default () => <Stack padding={20} height={500}>
  <style>{css}</style>
  <Text style={{ animation: "slide 20s linear both" }}>Moving</Text>
</Stack>;
`,
  });
  test("has its outline with it all the time", async ({ studio }) => {
    await studio.selectLayer(1);
    const text = studio.screen().getByText("Moving");
    const places: number[] = [];
    for (let i = 0; i < 5; i++) {
      const before = await studio.box(text);
      const marked = (await studio.selection().boundingBox())!;
      const after = await studio.box(text);
      places.push(marked.y);
      // It moves 20 px per second, so this allows for less than a fifth of a second.
      expect(marked.y).toBeGreaterThan(before.y - 4);
      expect(marked.y).toBeLessThan(after.y + 1);
      await studio.page.waitForTimeout(600);
    }
    expect(places[4]! - places[0]!).toBeGreaterThan(30);
  });
});

test.describe("the document of a frame", () => {
  /** Loads it again, and once more as soon as it is there if `twice`. */
  const reload = (page: Page, twice = false) =>
    page.evaluate((twice) => {
      const art = document.querySelector<HTMLElement>(".art")!;
      const iframe = art.querySelector("iframe")!;
      const seen = { loads: 0, blank: false };
      Object.assign(window, { seen });
      const go = () =>
        iframe.contentWindow!.postMessage({ nox: { type: "reload" } }, "*");
      iframe.addEventListener("load", () => {
        if (++seen.loads === 1 && twice) go();
      });
      new MutationObserver(() => {
        seen.blank ||= "blank" in art.dataset && !("ready" in art.dataset);
      }).observe(art, { attributes: true });
      go();
    }, twice);
  const seen = (page: Page) =>
    page.evaluate(
      () =>
        (window as unknown as { seen: { loads: number; blank: boolean } }).seen,
    );

  test("stays if another one was there a moment before", async ({
    studio,
    page,
  }) => {
    await reload(page, true);
    await expect.poll(async () => (await seen(page)).loads).toBe(2);
    await studio.loaded();
    // Longer than Studio waits for a document to say that it is its own.
    await page.waitForTimeout(1200);
    expect((await seen(page)).loads).toBe(2);
    await expect(studio.screen().getByText("Designer")).toBeVisible();
  });

  test("is hidden until the screen is in it", async ({ studio, page }) => {
    await reload(page);
    await expect.poll(async () => (await seen(page)).loads).toBe(1);
    await studio.loaded();
    expect((await seen(page)).blank).toBe(true);
    await expect(studio.screen().getByText("Designer")).toBeVisible();
  });

  test("comes back after a page of somebody else", async ({ studio, page }) => {
    const [frame] = page.frames().filter((f) => f !== page.mainFrame());
    await frame.goto("about:blank");
    await expect(studio.screen().getByText("Designer")).toBeVisible();
    await studio.loaded();
  });
});
