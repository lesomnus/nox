import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { type Page } from "@playwright/test";
import { expect, test, type Studio } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";

export default function NoteCard() {
  return (
    <Stack gap={16} padding={24} width={400}>
      <Text>Notes</Text>
    </Stack>
  );
}
`;
test.use({ source, agent: "scripted" });

/** Somebody else on this machine, who notes what arrives. */
let other: Server;
let host = "";
let asked: string[] = [];
const answers: Record<string, [type: string, text: string]> = {
  "/module.js": ["text/javascript", "export default 1;"],
  "/events": ["text/event-stream", "data: 1\n\n"],
};
test.beforeEach(async () => {
  asked = [];
  other = createServer((req, res) => {
    asked.push(req.url!);
    const [type, text] = answers[req.url!] ?? [
      "text/plain",
      "Remember the milk",
    ];
    res
      .writeHead(200, {
        "access-control-allow-origin": req.headers.origin ?? "*",
        "access-control-allow-credentials": "true",
        "content-type": type,
      })
      .end(text);
  });
  other.on("upgrade", (req, socket) => {
    asked.push(req.url!);
    socket.destroy();
  });
  await new Promise<void>((done) => other.listen(0, "127.0.0.1", done));
  host = `127.0.0.1:${(other.address() as AddressInfo).port}`;
});
test.afterEach(async () => {
  other.closeAllConnections();
  await new Promise((done) => other.close(done));
});

async function ask(page: Page, prompt: string) {
  const input = page.getByRole("textbox", { name: "Request" });
  if (!(await input.isVisible())) await page.keyboard.press("Control+j");
  await input.fill(prompt);
  await input.press("Enter");
}
const cardOf = (page: Page) =>
  page.getByRole("region", { name: "Run this code to preview it" });
const partsOf = (page: Page) => {
  const card = cardOf(page);
  return {
    card,
    run: card.getByRole("button", { name: "Run code" }),
    tick: card.getByRole("checkbox"),
    save: page
      .getByRole("region", { name: "Ready for you to review" })
      .getByRole("button", { name: "Save", exact: true }),
  };
};
/** Has the app do something, which a click on the canvas while designing does not. */
const press = (studio: Studio) =>
  studio
    .screen()
    .getByRole("button")
    .evaluate((button) => (button as HTMLElement).click());
const frameOf = async (studio: Studio) =>
  (await (await studio.node(0).elementHandle())!.ownerFrame())!;

test("code that talks to somebody needs a tick that names them", async ({
  studio,
  page,
}) => {
  await ask(page, `Load the note from http://${host}/note`);
  const { card, run, tick, save } = partsOf(page);
  await expect(card).toContainText(`Talks to ${host} with fetch`);
  await expect(card).toContainText("Loads react");
  await expect(save).toBeDisabled();
  await expect(run).toBeDisabled();
  await expect(tick).toHaveAccessibleName(
    new RegExp(`^Let it talk to ${host}`),
  );
  await tick.check();
  await expect(run).toBeEnabled();
  await expect(save).toBeEnabled();
  await tick.uncheck();
  await expect(run).toBeDisabled();
  await tick.check();
  await run.click();

  const button = studio.screen().getByRole("button");
  await expect(button).toHaveText("Load");
  await press(studio);
  await expect(button).toHaveText("Remember the milk");
  expect(asked).toEqual(["/note"]);
  await save.click();
  await expect.poll(studio.read).toContain(`fetch("http://${host}/note")`);

  // Who allowed what stays with the change.
  await page.getByRole("button", { name: "History", exact: true }).click();
  const saved = page.getByRole("region", { name: "Saved changes" });
  await saved.getByRole("button", { name: /^Load the note/ }).click();
  const allowed = saved.getByRole("list", { name: "What you allowed" });
  await expect(allowed).toHaveText(`Allowed: Talks to ${host} with fetch`);
});

test("code in a worker is not read, and its hosts are named", async ({
  studio,
  page,
}) => {
  await ask(page, `Load the note in a worker from http://${host}/note`);
  const { card, run, tick } = partsOf(page);
  await expect(card).toContainText("Runs code that this list cannot read");
  await expect(card).toContainText(`Talks to ${host}`);
  await expect(card).toContainText("Network: open to every address");
  await expect(card).toContainText(
    "This list is a reading of the code, not a guarantee. To block the network, set frameNetwork",
  );
  await expect(run).toBeDisabled();
  for (const one of await tick.all()) await one.check();
  await run.click();
  await press(studio);
  const button = studio.screen().getByRole("button");
  await expect(button).toHaveText("Remember the milk");
});

test("another client cannot leave the tick out", async ({ studio, page }) => {
  // What the page sends is taken out on its way, as by a client that knows nothing of it.
  const answers: string[] = [];
  await page.route("**/__nox/server/v1/**", async (route) => {
    const body = route.request().postDataJSON() as {
      op?: string;
      params?: { acknowledge?: string[] };
    } | null;
    if (!body?.params?.acknowledge) return route.fallback();
    delete body.params.acknowledge;
    const answer = await route.fetch({ postData: JSON.stringify(body) });
    answers.push(await answer.text());
    return route.fulfill({ response: answer });
  });
  await ask(page, `Load the note from http://${host}/note`);
  const { card, run, tick, save } = partsOf(page);
  await tick.check();
  await run.click();
  await expect(card.getByRole("alert")).toContainText("may send something out");
  await save.click();
  await expect.poll(() => answers.length).toBe(2);
  for (const text of answers) {
    const { error } = JSON.parse(text);
    expect(error.code).toBe("acknowledgement_required");
    expect(error.details.acknowledge).toEqual([host]);
  }
  await expect(card).toBeVisible();
  expect(studio.read()).toBe(source);
  expect(asked).toEqual([]);
});

test("an address that nobody can tell is named as one", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await ask(page, "Load the note from import.meta.env.VITE_NOTE");
  const { card, run, tick } = partsOf(page);
  await expect(card).toContainText("an address worked out at run time");
  await expect(run).toBeDisabled();
  await tick.check();
  await expect(run).toBeEnabled();
});

test("an address in a style that is put together needs a tick", async ({
  studio,
  page,
}) => {
  await ask(page, `Load the note in a style from http://${host}/note`);
  const { card, run, tick } = partsOf(page);
  await expect(card).toContainText("an address worked out at run time");
  await expect(card).not.toContainText("Uses nothing new");
  await expect(run).toBeDisabled();
  await tick.check();
  await run.click();
  const button = studio.screen().getByRole("button");
  await expect(button).toHaveText("Load");
  expect(asked).toEqual([]);
  // It is a way out indeed.
  await press(studio);
  await expect.poll(() => asked).toEqual(["/note"]);
});

test("code that stays at home needs no tick", async ({ studio, page }) => {
  await ask(page, "Add a follow button");
  const { card, run, tick } = partsOf(page);
  await expect(card).toContainText("Loads react");
  await expect(tick).toHaveCount(0);
  await expect(card).toContainText("not a guarantee");
  await run.click();
  await expect(studio.screen().getByRole("button")).toHaveText("Follow");
});

test.describe("with a policy", () => {
  const issues = async (page: Page) => {
    await page.getByRole("button", { name: /Issues?$/ }).click();
    return page.locator(".issues [data-blocked]");
  };
  test.describe("of the same origin", () => {
    test.use({
      network: "same-origin",
      // The browser logs what it blocks.
      logs: /Content Security Policy|violates the following|ERR_BLOCKED_BY_CSP/,
    });

    test("a tick lets nothing through, and Issues has what was blocked", async ({
      studio,
      page,
    }) => {
      await ask(page, `Load the note from http://${host}/note`);
      const { card, run, tick } = partsOf(page);
      await expect(card).toContainText(
        `The network policy of the screen blocks ${host}`,
      );
      await expect(card).toContainText("Network: only this app’s own server");
      await tick.check();
      await run.click();
      const button = studio.screen().getByRole("button");
      await expect(button).toHaveText("Load");
      await press(studio);
      await expect(button).toHaveText("No answer");
      expect(asked).toEqual([]);
      const blocked = await issues(page);
      await expect(blocked).toHaveCount(1);
      await expect(blocked).toContainText(
        `The screen tried to reach ${host}, which the frame policy blocks.`,
      );
      // The button counts it, and what the list says of it stands apart.
      await expect(
        page.locator(".docked").getByRole("button", { name: /Issue/ }),
      ).toHaveText("1Issue");
      const [text, tag] = await Promise.all([
        blocked.locator("span").first().boundingBox(),
        blocked.locator("small").boundingBox(),
      ]);
      expect(tag!.x - (text!.x + text!.width)).toBeGreaterThanOrEqual(8);
      // Once for each place.
      await press(studio);
      await blocked.getByRole("button", { name: `Dismiss: ${host}` }).click();
      await expect(blocked).toHaveCount(0);
      await press(studio);
      await expect(blocked).toHaveCount(1);
    });

    test("no other way out is open", async ({ studio, page }) => {
      const frame = await frameOf(studio);
      const heard = await frame.evaluate(async (host) => {
        const found = new Set<string>();
        document.addEventListener("securitypolicyviolation", (e) =>
          found.add(e.effectiveDirective),
        );
        const url = `http://${host}/out`;
        const add = (tag: string, name: string, value = url) => {
          const element = document.createElement(tag);
          element.setAttribute(name, value);
          document.body.append(element);
          return element;
        };
        add("img", "src");
        add("script", "src");
        add("iframe", "src");
        add("video", "src");
        add("object", "data");
        add("link", "rel", "stylesheet").setAttribute("href", url);
        const style = document.createElement("style");
        style.textContent = `@font-face { font-family: out; src: url(${url}) } body { font-family: out }`;
        document.head.append(style);
        await fetch(url).catch(() => {});
        navigator.sendBeacon(url, "x");
        try {
          new WebSocket(url.replace("http", "ws"));
        } catch {
          // Some browsers throw.
        }
        await import(/* @vite-ignore */ url).catch(() => {});
        // A document that is made here has the policy of this one.
        const inner = add("iframe", "srcdoc", "<p>") as HTMLIFrameElement;
        await new Promise((done) => (inner.onload = done));
        const { contentWindow } = inner as {
          contentWindow: (Window & typeof globalThis) | null;
        };
        await contentWindow!.fetch(url).catch(() => {});
        const worker = new Worker(
          URL.createObjectURL(
            new Blob([
              `fetch("${url}").then(() => postMessage("out"), () => postMessage("held"))`,
            ]),
          ),
        );
        found.add(
          await new Promise((done) => (worker.onmessage = (e) => done(e.data))),
        );
        return [...found];
      }, host);
      expect(heard).toEqual(
        expect.arrayContaining([
          "connect-src",
          "img-src",
          "frame-src",
          "media-src",
          "object-src",
          "script-src-elem",
          "style-src-elem",
          "held",
        ]),
      );
      expect(heard).not.toContain("out");
      expect(asked).toEqual([]);
      await expect(await issues(page)).toHaveCount(1);
    });

    test("a frame that leaves is held by the page around it", async ({
      studio,
      page,
    }) => {
      const frame = await frameOf(studio);
      // The frame stops this by itself, unless the code of the screen keeps it from that.
      await frame.evaluate((host) => {
        Event.prototype.preventDefault = () => {};
        // Later, or else the answer to this has no frame to come from.
        setTimeout(() => (location.href = `http://${host}/left?secret`));
      }, host);
      await expect(await issues(page)).toContainText(host);
      expect(asked).toEqual([]);
    });
  });

  test.describe("with a list", () => {
    test.use({
      network: "listed 127.0.0.1:*",
      logs: /Content Security Policy|violates the following|ERR_BLOCKED_BY_CSP/,
    });

    test("lets the app reach its own backend and nobody else", async ({
      studio,
      page,
    }) => {
      const frame = await frameOf(studio);
      const get = (url: string) =>
        frame.evaluate(
          (url) =>
            fetch(url).then(
              (answer) => answer.text(),
              () => "blocked",
            ),
          url,
        );
      expect(await get(`http://${host}/note`)).toBe("Remember the milk");
      const elsewhere = host.replace("127.0.0.1", "localhost");
      expect(await get(`http://${elsewhere}/note`)).toBe("blocked");
      expect(asked).toEqual(["/note"]);
      const blocked = await issues(page);
      await expect(blocked).toHaveCount(1);
      await expect(blocked).toContainText(elsewhere);
    });
  });

  /** Uses each way to send something, and waits until it has worked or failed. */
  const WAYS = {
    fetch: (url: string) => fetch(`${url}/fetch`).catch(() => {}),
    beacon: (url: string) =>
      new Promise<void>((done) => {
        navigator.sendBeacon(`${url}/beacon`, "x");
        setTimeout(done, 200);
      }),
    socket: (url: string) =>
      new Promise<void>((done) => {
        try {
          const socket = new WebSocket(`${url.replace("http", "ws")}/socket`);
          socket.onerror = socket.onopen = () => done();
        } catch {
          done();
        }
      }),
    events: (url: string) =>
      new Promise<void>((done) => {
        const source = new EventSource(`${url}/events`);
        source.onerror = source.onmessage = () => {
          source.close();
          done();
        };
      }),
    "module.js": (url: string) => import(`${url}/module.js`).catch(() => {}),
  };
  for (const [network, open] of [
    ["same-origin", false],
    ["listed api.example.com", false],
    // The same calls do arrive if the policy lets them through.
    ["listed 127.0.0.1:*", true],
  ] as const)
    test.describe(`of ${network}`, () => {
      test.use({
        network,
        logs: /Content Security Policy|violates the following|ERR_BLOCKED_BY_CSP|WebSocket|EventSource/,
      });
      for (const [way, send] of Object.entries(WAYS))
        test(`${open ? "lets" : "holds"} ${way}`, async ({ studio, page }) => {
          const frame = await frameOf(studio);
          await frame.evaluate(send, `http://${host}`);
          if (open) {
            await expect.poll(() => asked).toContain(`/${way}`);
            return;
          }
          const blocked = await issues(page);
          await expect(blocked).toHaveCount(1);
          await expect(blocked).toContainText(host);
          expect(asked).toEqual([]);
        });
    });

  for (const network of ["same-origin", "listed api.example.com"])
    test.describe(`that is ${network}`, () => {
      test.use({
        network,
        files: {
          "own.svg": `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"><rect width="30" height="20" fill="red"/></svg>`,
          "own.module.css": `.box { background: url("./own.svg"); }\n`,
        },
        source: `import { Stack, Text } from "@lesomnus/nox";
import own from "./own.svg";
import styles from "./own.module.css";

export default function Card() {
  return (
    <Stack gap={16} padding={24} width={400}>
      <Text>Notes</Text>
      <img src={own} alt="Own" />
      <div className={styles.box}>Box</div>
    </Stack>
  );
}
`,
      });

      // Nothing may be blocked, which the browser would log and fail the test.
      test("leaves the app, its updates and its pictures alone", async ({
        studio,
        page,
      }) => {
        const frame = await frameOf(studio);
        const picture = studio.screen().getByAltText("Own");
        await expect(picture).toHaveJSProperty("naturalWidth", 30);
        await expect(studio.screen().getByText("Box")).toHaveCSS(
          "background-image",
          /^url\(/,
        );
        const fonts = await frame.evaluate(async () => {
          const all = await Promise.all(
            [...document.fonts].map((font) =>
              font.load().then(
                () => "loaded",
                () => "failed",
              ),
            ),
          );
          return [...new Set(all)];
        });
        expect(fonts).toEqual(["loaded"]);
        // An update, without loading the frame again.
        await frame.evaluate(() => Object.assign(window, { stayed: true }));
        await studio.writeOutside(studio.read().replace("Notes", "Changed"));
        await expect(studio.screen().getByText("Changed")).toBeVisible();
        expect(await frame.evaluate(() => "stayed" in window)).toBe(true);
        await ask(page, "Take a screenshot at 640");
        const chat = page.getByRole("log", { name: "Conversation" });
        await expect(
          chat.getByRole("img", { name: /Looked at/ }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Issues" }),
        ).toBeVisible();
      });
    });
});
