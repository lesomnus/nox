import { test as base } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { stripVTControlCharacters } from "node:util";
import { attachStall, watch } from "./stall";
import { expect, slowEvents, Studio } from "./studio";

// Studio as a dev tool of an app that is not in this repository. The app is a copy of one in
// `examples` in a temporary directory and has nothing but its own packages, with the next major
// version of Vite.
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

/** If something else takes it meanwhile, Studio goes on with the next one. */
const freePort = () =>
  new Promise<number>((found, failed) => {
    const server = createServer().once("error", failed);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => found(port));
    });
  });

export class App {
  constructor(readonly example: Example) {}
  readonly root = mkdtempSync(join(tmpdir(), "nox-external-app-"));

  run(command: string, ...args: string[]) {
    return execFileSync(command, args, { cwd: this.root, encoding: "utf8" });
  }
  git = (...args: string[]) =>
    this.run(
      "git",
      ...["user.name=Test", "user.email=test@localhost", "core.autocrlf=false"]
        .map((setting) => ["-c", setting])
        .flat(),
      ...args,
    );
  /** The changed lines, without the ones around them. */
  diff = () =>
    this.git("diff", "-U0")
      .split("\n")
      .filter((line) => /^[-+](?![-+])/.test(line));
  read = (file: string) => readFileSync(join(this.root, file), "utf8");

  install() {
    cpSync(resolve("examples", this.example.name), this.root, {
      recursive: true,
    });
    const packages = join(this.root, "packages");
    execFileSync(npm, ["run", "build"], { stdio: "ignore" });
    execFileSync("node", ["scripts/pack-studio.mjs", packages]);
    const pack = ["pack", "--ignore-scripts", "--pack-destination", packages];
    execFileSync(npm, pack, { stdio: "ignore" });
    const { version, devDependencies } = JSON.parse(
      readFileSync("package.json", "utf8"),
    );
    // What the scripted agent needs, which stands in for a model.
    const mcp = "@modelcontextprotocol/client";
    this.run(
      npm,
      "install",
      "--no-save",
      "--no-package-lock",
      "--no-audit",
      "--no-fund",
      "--ignore-scripts",
      process.env.NOX_VERSION
        ? `@lesomnus/nox@${process.env.NOX_VERSION}`
        : `./packages/lesomnus-nox-${version}.tgz`,
      `./packages/lesomnus-nox-studio-${version}.tgz`,
      `${mcp}@${devDependencies[mcp]}`,
    );
    rmSync(packages, { recursive: true });
    for (const [file, text] of Object.entries(this.example.files ?? {}))
      writeFileSync(join(this.root, file), text);
    this.git("init", "--quiet");
    this.git("add", ".");
    this.git("commit", "--quiet", "--message", "The app");
  }

  /** The program behind `npx nox-studio`. */
  readonly cli = join(
    this.root,
    "node_modules/@lesomnus/nox-studio/apps/studio/package/cli.mjs",
  );
  /** Starts Studio and returns its address. */
  async start(server: string, env: Record<string, string> = {}) {
    const child = spawn("node", [this.cli, "--port", `${await freePort()}`], {
      cwd: this.root,
      env: {
        ...process.env,
        NOX_STUDIO_SERVER: server,
        NOX_STUDIO_AGENT: "scripted",
        NOX_STUDIO_STATE_DIR: "",
        ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let log = "";
    child.stderr.on("data", (text) => (log += text));
    const ended = new Promise<void>((done) => child.once("exit", () => done()));
    const stop = async () => {
      child.kill("SIGTERM");
      await ended;
    };
    const url = await new Promise<string>((found, failed) => {
      createInterface({ input: child.stdout }).on("line", (line) => {
        const text = stripVTControlCharacters(line);
        log += text + "\n";
        const [address] = /http:\/\/127\.0\.0\.1:\d+\//.exec(text) ?? [];
        if (address) found(address);
      });
      void ended.then(() => failed(new Error(`Studio ended:\n${log}`)));
    });
    return { url, stop, log: () => log.split("\n").slice(-50) };
  }
}

export const built = (name: string) =>
  resolve(
    "apps/studio/server/target/debug",
    process.platform === "win32" ? `${name}.exe` : name,
  );

type Example = {
  name: string;
  screen: string;
  /** What some files of the copy say instead, also of the installed packages. */
  files?: Record<string, string>;
};
export const test = base.extend<
  { studio: Studio },
  { app: App; example: Example }
>({
  example: [
    { name: "studio-app", screen: "src/screens/account.tsx" },
    { option: true, scope: "worker" },
  ],
  app: [
    async ({ example }, use) => {
      const app = new App(example);
      try {
        app.install();
        await use(app);
      } finally {
        rmSync(app.root, { recursive: true, force: true });
      }
    },
    { scope: "worker", timeout: 300_000 },
  ],
  studio: async ({ app, example, page }, use, info) => {
    app.git("checkout", "--quiet", ".");
    const { url, stop, log } = await app.start(
      process.env.NOX_STUDIO_SERVER ?? built("nox-studio-server"),
    );
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const explain = watch(page);
    const tell = async () =>
      attachStall(info, await explain({ "The servers": log() }));
    try {
      await slowEvents(page);
      // As in `studio.ts`. The screen follows Studio, and Nox is dark by itself.
      await page.addInitScript(() => {
        if (self === top && location.protocol !== "about:")
          localStorage["nox.theme"] ??= "dark";
      });
      await page.goto(url);
      const file = join(app.root, example.screen);
      const studio = new Studio(page, url, file);
      const started = async () => {
        await expect(studio.layers().first()).toBeVisible({ timeout: 60_000 });
        await studio.loaded();
      };
      await started().catch(async (e) => {
        await tell();
        throw e;
      });
      page.setDefaultTimeout(10_000);
      await use(studio);
      if (info.errors.length) await tell();
      expect(errors).toEqual([]);
    } finally {
      await stop();
    }
  },
});

/** The first layer with this name, or with this text beside it. */
export const layer = (studio: Studio, hasText: string | RegExp) =>
  studio.layers().filter({ hasText }).first();
export async function open(studio: Studio, name: string) {
  await studio.page.getByRole("combobox", { name: "Screen" }).click();
  await studio.page.getByRole("option", { name, exact: true }).click();
  await expect(
    studio.page.getByRole("combobox", { name: "Screen" }),
  ).toContainText(name);
  await expect(studio.layers().first()).toBeVisible({ timeout: 60_000 });
}

/** The next values of the selection are for its `style`, and not for its class. */
export async function onElementOnly({ page }: Studio) {
  await page.getByRole("combobox", { name: "New values go to" }).click();
  await page.getByRole("option", { name: /^This element only/ }).click();
}

const TAGS = "body, h1, button, input, a";
/** Whether the frame draws the elements of a screen as the app does that Vite serves by itself. */
export async function expectSameLooks(app: App, studio: Studio) {
  const { page } = studio;
  const vite = join(app.root, "node_modules/vite/bin/vite.js");
  const child = spawn("node", [vite, "--port", "0", "--host", "127.0.0.1"], {
    cwd: app.root,
    stdio: ["ignore", "pipe", "ignore"],
  });
  const own = await page.context().newPage();
  try {
    const url = await new Promise<string>((found) =>
      createInterface({ input: child.stdout }).on("line", (line) => {
        const text = stripVTControlCharacters(line);
        const [address] = /http:\/\/127\.0\.0\.1:\d+\//.exec(text) ?? [];
        if (address) found(address);
      }),
    );
    const width = await studio
      .screen()
      .locator("html")
      .evaluate(() => innerWidth);
    await own.setViewportSize({ width, height: 900 });
    await own.goto(url);
    await expect(own.locator("button").first()).toBeVisible();
    const looks = (elements: (HTMLElement | SVGElement)[]) =>
      elements.map((element) => {
        const style = getComputedStyle(element);
        const values = [...style]
          // They follow from the size of the window.
          .filter((name) => !/^(height|block-size|.*-origin)$/.test(name))
          .map((name) => `${name}: ${style.getPropertyValue(name)}`)
          // Variables come in any order.
          .sort();
        return [element.tagName, ...values];
      });
    const there = await own.locator(TAGS).evaluateAll(looks);
    expect(there.length).toBeGreaterThan(2);
    await expect
      .poll(() => studio.screen().locator(TAGS).evaluateAll(looks))
      .toEqual(there);
  } finally {
    await own.close();
    child.kill("SIGTERM");
  }
}
