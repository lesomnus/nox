import {
  test as base,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer as listenOn } from "node:net";
import { dirname, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { createLogger, createServer } from "vite";
import { forgetTrace, trace, traced } from "../vite/trace";
import { attachStall, watch } from "./stall";

export { expect };
export const profile = `import {useState} from "react";
import {Stack, Text, Button} from "@lesomnus/nox";
export default function Profile(){
  const [following,setFollowing]=useState(false);
  const name="Lin Park";
  return <Stack width={420} gap={16} padding={24} background="#232427">
    <Stack direction="row"><Text>{name}</Text></Stack>
    <Text>Designer</Text>
    <Button type="button" onClick={() => setFollowing(!following)}>{following ? "Following" : "Follow"}</Button>
  </Stack>;
}`;

/**
 * The same screen after an edit for which the line of the first tag has no room. Prettier would
 * then write it like this, with an attribute per line if there are several arguments.
 */
export const laidOut = (...attributes: string[]) => {
  const [head, body] = profile.split(/  return <Stack.*>\n/);
  const tag =
    attributes.length > 1
      ? `<Stack\n${attributes.map((a) => `      ${a}\n`).join("")}    >`
      : `<Stack ${attributes[0]}>`;
  const children = body.split("  </Stack>;")[0].replace(/^/gm, "  ").trimEnd();
  return `${head}  return (\n    ${tag}\n${children}\n    </Stack>\n  );\n}`;
};

/**
 * A port that nobody uses. Vite takes 0 for its default port and counts up from there, so another
 * server could get the port of one that a test stops for a moment. The system hands out ports from
 * 32768 on by itself.
 */
export async function freePort(): Promise<number> {
  for (;;) {
    const port = 20_000 + Math.floor(Math.random() * 12_000);
    const free = await new Promise<boolean>((resolve) => {
      const probe = listenOn();
      probe.once("error", () => resolve(false));
      probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
    });
    if (free) return port;
  }
}

export const eventDelay = Number(process.env.NOX_STUDIO_EVENT_DELAY ?? 0);
/**
 * With `NOX_STUDIO_EVENT_DELAY=500` a page hears that much later what the edit server tells, as on a
 * slow machine. A test that acts before Studio knows of a change then fails every time.
 */
export async function slowEvents(page: Page, delay = eventDelay) {
  if (!delay) return;
  await page.routeWebSocket(/\/v1\/events$/, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((data) => void setTimeout(() => socket.send(data), delay));
  });
}

type ClickOptions = {
  modifiers?: ("Alt" | "Shift" | "Control" | "ControlOrMeta")[];
  /** From the top-left corner of the element. */
  at?: { x: number; y: number };
  button?: "left" | "middle" | "right";
  clickCount?: number;
};
/** What the inspector calls a property, or a part of one, such as `rule 1 rowGap`. */
export function spoken(name: string) {
  const labels: Record<string, string> = {
    content: "Text",
    "aria-label": "Accessible label",
    className: "Classes",
    paddingX: "Horizontal padding",
    paddingY: "Vertical padding",
    as: "Element",
    alt: "Alt text",
    href: "Link",
    src: "URL",
    boxShadow: "Shadow",
  };
  // A primitive says the rest in its style, under the label alone.
  name = name.replace(/^style /, "");
  const [first] = name.split(" ");
  if (Object.hasOwn(labels, first))
    return labels[first] + name.slice(first.length);
  const words = name.replace(/[A-Z]/g, (c, at) =>
    at ? (name[at - 1] === " " ? c : ` ${c.toLowerCase()}`) : c,
  );
  return words[0].toUpperCase() + words.slice(1);
}
/** One Studio server on a free port, editing a temporary copy of a screen. */
export class Studio {
  constructor(
    readonly page: Page,
    readonly url: string,
    readonly file: string,
    /** Ends the development server, as a restart does. */
    readonly stop = async () => {},
  ) {}
  /** The same Studio in a window of somebody else, with its own session. */
  async another() {
    const context = await this.page.context().browser()!.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await slowEvents(page);
    await page.goto(this.url);
    const other = new Studio(page, this.url, this.file);
    await expect(other.layers().first()).toBeVisible({ timeout: 20_000 });
    await other.loaded();
    return other;
  }
  read = () => readFileSync(this.file, "utf8");
  /**
   * Changes the file as another program does. Studio does not know of it yet, which is right for a
   * test about that moment. Any other one takes `writeOutside`.
   */
  write = (text: string) => writeFileSync(this.file, text);
  /**
   * Changes the file as another program does, and waits until Studio goes on from there. The canvas
   * can show the change before the edit server tells of it, and that then ends a drag.
   */
  async writeOutside(text: string) {
    this.write(text);
    await this.saved(text);
  }
  /**
   * Wait until the file has exactly this content, the edit server has told Studio so, Studio is
   * idle and the canvas shows it.
   */
  async saved(text: string) {
    await expect.poll(this.read).toBe(text);
    const revision = createHash("sha256").update(text).digest("hex");
    const state = this.page.locator(".save-state:not([data-behind])");
    await expect(state).toHaveAttribute("data-saved", revision);
    await expect(state).toHaveAttribute("data-shown", revision);
    await expect(state).toContainText("Saved to");
  }
  layers = () => this.page.getByRole("treeitem");
  /** The document in a frame. Without a number, the frame that is being edited. */
  screen = (frame?: number) =>
    this.page.frameLocator(
      `.art[data-${frame === undefined ? 'active="true"' : `frame="${frame}"`}] iframe`,
    );
  node = (index: number, frame?: number) =>
    this.screen(frame).locator(`[data-nox-node="n${index}"]`);
  /** Every frame shows the screen at its final size. */
  async loaded() {
    await expect(this.page.locator(".art:not([data-ready])")).toHaveCount(0, {
      timeout: 40000,
    });
  }
  /**
   * Where an element is in the window. Playwright does not see that the canvas scales a frame of
   * another origin.
   */
  async box(target: Locator) {
    const handle = (await target.elementHandle())!;
    const frame = (await handle.ownerFrame())!;
    if (frame === this.page.mainFrame()) return (await target.boundingBox())!;
    const outer = await (
      await frame.frameElement()
    ).evaluate((iframe) => {
      const { offsetWidth } = iframe as HTMLElement;
      const { x, y, width } = (iframe as HTMLElement).getBoundingClientRect();
      return { x, y, scale: width / offsetWidth };
    });
    const inner = await handle.evaluate((node) => {
      const { x, y, width, height } = (
        node as unknown as Element
      ).getBoundingClientRect();
      return { x, y, width, height };
    });
    return {
      x: outer.x + inner.x * outer.scale,
      y: outer.y + inner.y * outer.scale,
      width: inner.width * outer.scale,
      height: inner.height * outer.scale,
    };
  }
  /** Click where an element is. While designing, the canvas gets the click and not the element. */
  async click(
    target: Locator,
    { modifiers = [], at, ...options }: ClickOptions = {},
  ) {
    const box = await this.box(target);
    for (const key of modifiers) await this.page.keyboard.down(key);
    await this.page.mouse.click(
      box.x + (at?.x ?? box.width / 2),
      box.y + (at?.y ?? box.height / 2),
      options,
    );
    for (const key of modifiers) await this.page.keyboard.up(key);
  }
  async hover(target: Locator) {
    const { x, y } = await this.center(target);
    await this.page.mouse.move(x, y);
  }
  selection = () => this.page.locator(".selection");
  /** By the name of its property. */
  field = (name: string) =>
    this.page.getByRole("spinbutton", { name: spoken(name), exact: true });
  button = (name: string) =>
    this.page.getByRole("button", { name, exact: true });
  /**
   * The window has its new size before the page hears of it. Both happened once a frame is drawn,
   * and nobody sees what a measurement in between would find.
   */
  async resize(width: number, height: number) {
    await this.page.setViewportSize({ width, height });
    await this.page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(resolve)),
    );
  }
  async selectLayer(index: number) {
    await this.layers().nth(index).click();
    await expect(this.layers().nth(index)).toHaveAttribute(
      "aria-selected",
      "true",
    );
  }
  async center(target: Locator) {
    const box = await this.box(target);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  /** Press at the center of an element and move, leaving the button down. */
  async dragBy(target: Locator, dx: number, dy: number) {
    const { x, y } = await this.center(target);
    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    await this.page.mouse.move(x + dx, y + dy, { steps: 5 });
  }
  async choose(name: string, value: string) {
    await this.page
      .getByRole("combobox", { name: spoken(name), exact: true })
      .click();
    await this.page.getByRole("option", { name: value, exact: true }).click();
  }
}

export const test = base.extend<{
  source: string;
  agent: "off" | "scripted";
  /** Errors in the console that a test expects. Any other one fails it. */
  logs: RegExp | undefined;
  /** Reads the types of the components that the screens import, which takes seconds. */
  types: boolean;
  /** Other files next to the screen or below, by path. */
  files: Record<string, string>;
  /** Where the code of the screen may go: a mode, and the hosts after it. */
  network: string;
  /** The configuration of the project, which Studio can change. */
  config: string | undefined;
  studio: Studio;
}>({
  source: [profile, { option: true }],
  // Never the account of whoever runs the tests.
  agent: ["off", { option: true }],
  logs: [undefined, { option: true }],
  types: [false, { option: true }],
  files: [{}, { option: true }],
  network: ["", { option: true }],
  config: [undefined, { option: true }],
  studio: async (
    { page, source, agent, logs, types, files, network, config },
    use,
    info,
  ) => {
    const [mode = "", ...hosts] = network.split(" ");
    process.env.NOX_STUDIO_FRAME_NETWORK = mode;
    process.env.NOX_STUDIO_FRAME_HOSTS = hosts.join();
    const root = resolve("apps/studio");
    const dir = mkdtempSync(resolve(root, ".screen-"));
    const file = resolve(dir, "profile.tsx");
    writeFileSync(file, source);
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(resolve(dir, name)), { recursive: true });
      writeFileSync(resolve(dir, name), text);
    }
    if (config !== undefined)
      writeFileSync(resolve(dir, "nox-studio.config.ts"), config);
    process.env.NOX_STUDIO_CONFIG_DIR = dir;
    process.env.NOX_SCREEN = file;
    // One edit server can run per state directory, and somebody may be using Studio.
    process.env.NOX_STUDIO_STATE_DIR = resolve(dir, "state");
    process.env.NOX_STUDIO_AGENT = agent;
    process.env.NOX_STUDIO_TYPES = types ? "on" : "off";
    forgetTrace();
    // The terminal gets the warnings, and a test that fails gets everything.
    const customLogger = createLogger("warn");
    for (const level of ["info", "warn", "error"] as const) {
      const say = customLogger[level];
      customLogger[level] = (text, options) => {
        trace("dev", stripVTControlCharacters(text));
        say(text, options);
      };
    }
    const server = await createServer({
      configFile: resolve(root, "vite.config.ts"),
      customLogger,
      server: { port: await freePort() },
    });
    const explain = watch(page);
    const tell = async () =>
      attachStall(
        info,
        await explain({
          "The dev server": traced("dev"),
          "The edit server": traced("edit"),
        }),
      );
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      const text = `${message.text()} (${message.location().url})`;
      if (!logs?.test(text)) errors.push(text);
    });
    try {
      await server.listen();
      const url = server.resolvedUrls!.local[0];
      await slowEvents(page);
      // Every window of a test begins dark, as the specs expect. `another` follows the system.
      await page.addInitScript(() => {
        if (self === top && location.protocol !== "about:")
          localStorage["nox.theme"] ??= "dark";
      });
      await page.goto(url);
      const studio = new Studio(page, url, file, () => server.close());
      const started = async () => {
        const empty = page.getByRole("region", { name: "Empty screen" });
        // A busy machine needs 20 seconds for this. A start that hangs never gets there.
        await expect(studio.layers().or(empty).first()).toBeVisible({
          timeout: 60000,
        });
        await studio.loaded();
      };
      await started().catch(async (e) => {
        await tell();
        throw e;
      });
      page.setDefaultTimeout(10_000);
      await use(studio);
      // Before the servers end, which the page would tell about instead.
      if (info.errors.length) await tell();
      expect(errors).toEqual([]);
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
});
