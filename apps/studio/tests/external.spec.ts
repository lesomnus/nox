import { test as base } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { stripVTControlCharacters } from "node:util";
import { expect, Studio } from "./studio";

// Studio as a dev tool of an app that is not in this repository. The app is a copy of
// `examples/studio-app` in a temporary directory and has nothing but its own packages, with the
// next major version of Vite.
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

class App {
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
    cpSync(resolve("examples/studio-app"), this.root, { recursive: true });
    const packages = join(this.root, "packages");
    execFileSync(npm, ["run", "build"], { stdio: "ignore" });
    execFileSync("node", ["scripts/pack-studio.mjs", packages]);
    const pack = ["pack", "--ignore-scripts", "--pack-destination", packages];
    execFileSync(npm, pack, { stdio: "ignore" });
    const { version } = JSON.parse(readFileSync("package.json", "utf8"));
    this.run(
      npm,
      "install",
      "--no-save",
      "--no-package-lock",
      "--no-audit",
      "--no-fund",
      "--ignore-scripts",
      `./packages/lesomnus-nox-${version}.tgz`,
      `./packages/lesomnus-nox-studio-${version}.tgz`,
    );
    rmSync(packages, { recursive: true });
    this.git("init", "--quiet");
    this.git("add", ".");
    this.git("commit", "--quiet", "--message", "The app");
  }

  /** Starts `npx nox-studio` and returns its address. */
  async start(server: string) {
    const cli = join(
      this.root,
      "node_modules/@lesomnus/nox-studio/apps/studio/package/cli.mjs",
    );
    const child = spawn("node", [cli, "--port", "0"], {
      cwd: this.root,
      env: {
        ...process.env,
        NOX_STUDIO_SERVER: server,
        NOX_STUDIO_AGENT: "off",
        NOX_STUDIO_STATE_DIR: "",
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
    return { url, stop };
  }
}

const test = base.extend<{ studio: Studio }, { app: App }>({
  app: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const app = new App();
      try {
        app.install();
        await use(app);
      } finally {
        rmSync(app.root, { recursive: true, force: true });
      }
    },
    { scope: "worker", timeout: 300_000 },
  ],
  studio: async ({ app, page }, use) => {
    app.git("checkout", "--quiet", ".");
    const name =
      process.platform === "win32"
        ? "nox-studio-server.exe"
        : "nox-studio-server";
    const { url, stop } = await app.start(
      process.env.NOX_STUDIO_SERVER ??
        resolve("apps/studio/server/target/debug", name),
    );
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.goto(url);
      const file = join(app.root, "src/screens/account.tsx");
      const studio = new Studio(page, url, file);
      await expect(studio.layers().first()).toBeVisible({ timeout: 60_000 });
      await studio.loaded();
      await use(studio);
      expect(errors).toEqual([]);
    } finally {
      await stop();
    }
  },
});

const layer = (studio: Studio, name: string | RegExp) =>
  studio.page.getByRole("treeitem", { name }).first();
async function open(studio: Studio, name: string) {
  await studio.page.getByRole("combobox", { name: "Screen" }).click();
  await studio.page.getByRole("option", { name, exact: true }).click();
  await expect(
    studio.page.getByRole("combobox", { name: "Screen" }),
  ).toContainText(name);
  await expect(studio.layers().first()).toBeVisible({ timeout: 60_000 });
}

test("a screen runs with the app's providers, properties and styles", async ({
  app,
  studio,
}) => {
  const screen = studio.node(0);
  await expect(screen).toContainText("Signed in as Ada Example");
  // From the setup, the variables of the app's Vite configuration, and its stylesheet.
  await expect(screen).toContainText("Northwind");
  await expect(screen).toContainText("eu-west");
  await expect(screen).toHaveCSS("padding-left", "16px");
  await open(studio, "orders");
  await expect(studio.node(0)).toContainText("Paper");
  // Looking changes nothing, and Studio leaves nothing behind.
  expect(app.git("status", "--porcelain")).toBe("");
});

test("edits touch only their own characters, and undo restores the file", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  const before = studio.read();
  await layer(studio, /^Stack/).click();
  await studio.field("Gap").fill("20");
  await studio.field("Gap").press("Enter");
  await expect
    .poll(app.diff)
    .toEqual([
      "-\t\t\t<Stack gap={16} padding={8}   width={360}>",
      "+\t\t\t<Stack gap={20} padding={8}   width={360}>",
    ]);
  await layer(studio, /Save/).click();
  await page.getByRole("textbox", { name: "Content" }).fill("Save changes");
  await page.keyboard.press("Enter");
  await expect
    .poll(app.diff)
    .toEqual([
      "-\t\t\t<Stack gap={16} padding={8}   width={360}>",
      "+\t\t\t<Stack gap={20} padding={8}   width={360}>",
      '-\t\t\t\t\t<Button type="button" loading={saving} onClick={() => void save()}>Save</Button>',
      '+\t\t\t\t\t<Button type="button" loading={saving} onClick={() => void save()}>Save changes</Button>',
    ]);
  await studio.button("Undo").click();
  await expect.poll(() => app.diff().length).toBe(2);
  await studio.button("Undo").click();
  await expect.poll(studio.read).toBe(before);
  expect(app.git("status", "--porcelain")).toBe("");
});
