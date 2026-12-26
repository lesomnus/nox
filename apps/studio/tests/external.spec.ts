import { test as base } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { stripVTControlCharacters } from "node:util";
import { expectFreshLooks } from "./looks";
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
  async start(server: string) {
    const child = spawn("node", [this.cli, "--port", "0"], {
      cwd: this.root,
      env: {
        ...process.env,
        NOX_STUDIO_SERVER: server,
        NOX_STUDIO_AGENT: "scripted",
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

const built = (name: string) =>
  resolve(
    "apps/studio/server/target/debug",
    process.platform === "win32" ? `${name}.exe` : name,
  );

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
    const { url, stop } = await app.start(
      process.env.NOX_STUDIO_SERVER ?? built("nox-studio-server"),
    );
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.goto(url);
      const file = join(app.root, "src/screens/account.tsx");
      const studio = new Studio(page, url, file);
      await expect(studio.layers().first()).toBeVisible({ timeout: 60_000 });
      await studio.loaded();
      page.setDefaultTimeout(10_000);
      await use(studio);
      expect(errors).toEqual([]);
    } finally {
      await stop();
    }
  },
});

/** The first layer with this name, or with this text beside it. */
const layer = (studio: Studio, hasText: string | RegExp) =>
  studio.layers().filter({ hasText }).first();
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

test("a screen looks the same after another one as in a new page", async ({
  studio,
}) => {
  test.slow();
  const file = studio.page.locator(".save-state");
  for (const [before, name] of [
    ["orders", "account"],
    ["account", "welcome"],
    ["invoice", "orders"],
    ["welcome", "invoice"],
  ]) {
    await open(studio, before);
    await expect(file).toContainText(before);
    await open(studio, name);
    await expect(file).toContainText(name);
    await expectFreshLooks(studio);
  }
});

test("edits touch only their own characters, and undo restores the file", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  const before = studio.read();
  await layer(studio, "Stack").click();
  await studio.field("gap").fill("20");
  await studio.field("gap").press("Enter");
  await expect
    .poll(app.diff)
    .toEqual([
      "-\t\t\t<Stack gap={16} padding={8}   width={360}>",
      "+\t\t\t<Stack gap={20} padding={8}   width={360}>",
    ]);
  await layer(studio, "Save").click();
  await page
    .getByRole("textbox", { name: "Text", exact: true })
    .fill("Save changes");
  await page.keyboard.press("Enter");
  await expect.poll(app.diff).toEqual([
    "-\t\t\t<Stack gap={16} padding={8}   width={360}>",
    "+\t\t\t<Stack gap={20} padding={8}   width={360}>",
    '-\t\t\t\t\t<Button type="button" loading={saving} onClick={() => void save()}>Save</Button>',
    // It has 98 columns, and the project allows 100.
    '+\t\t\t\t\t<Button type="button" loading={saving} onClick={() => void save()}>Save changes</Button>',
  ]);
  await studio.button("Undo").click();
  await expect.poll(() => app.diff().length).toBe(2);
  await studio.button("Undo").click();
  await expect.poll(studio.read).toBe(before);
  expect(app.git("status", "--porcelain")).toBe("");
});

test("the editing flow keeps data, session and event code", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  const before = studio.read();
  const count = await studio.layers().count();
  /** Undoes the last edit. The page follows the file, and its rows mean other layers until then. */
  const undo = async () => {
    await studio.button("Undo").click();
    await expect.poll(studio.read).toBe(before);
    await expect(studio.layers()).toHaveCount(count);
  };
  await layer(studio, /^Text\s*Account/).click();
  await page.keyboard.press("Control+d");
  await expect.poll(app.diff).toHaveLength(1);
  await undo();

  await layer(studio, "Save").click();
  await page.keyboard.press("Shift+A");
  const button =
    '<Button type="button" loading={saving} onClick={() => void save()}>Save</Button>';
  await expect.poll(app.diff).toEqual([
    `-\t\t\t\t\t${button}`,
    // It leaves the button where it is, with the gap of the row around it.
    '+\t\t\t\t\t<Stack direction="row" gap="sm">',
    `+\t\t\t\t\t\t${button}`,
    "+\t\t\t\t\t</Stack>",
  ]);
  await undo();
  await studio.button("Redo").click();
  await expect.poll(() => app.diff().length).toBe(4);
  await undo();

  // A new component joins the import of the file, in its style.
  await layer(studio, /^Text\s*Account/).click();
  await page.keyboard.press("/");
  await page.getByRole("combobox", { name: "Find a component" }).fill("divid");
  await page.keyboard.press("Enter");
  await expect
    .poll(app.diff)
    .toEqual([
      "-import { Button, Dialog, Section, Stack, Text } from '@lesomnus/nox'",
      "+import { Button, Dialog, Section, Stack, Text, Divider } from '@lesomnus/nox'",
      "+\t\t\t\t<Divider />",
    ]);
  await expect(layer(studio, "Divider")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.keyboard.press("Control+[");
  await expect
    .poll(studio.read)
    .toContain("\t\t\t\t<Divider />\n\t\t\t\t<Text as='h1'");

  // Somebody else saves the file, and editing goes on from there.
  studio.write(studio.read().replace("padding={8}", "padding={10}"));
  await layer(studio, "Stack").click();
  await expect(studio.field("padding")).toHaveValue("10");
  await studio.field("gap").fill("20");
  await studio.field("gap").press("Enter");
  await expect
    .poll(studio.read)
    .toContain("<Stack gap={20} padding={10}   width={360}>");

  // The result is still the app's own code.
  app.run("npx", "--no-install", "tsc");
  app.run("npx", "--no-install", "vite", "build");
  const bundle = app.run("node", "-e", BUNDLE);
  expect(bundle).toContain("account.save");
  expect(bundle).not.toMatch(/nox-studio|data-nox-node|__noxScreen/);
});

/** Prints all scripts of the built app. */
const BUNDLE = `const fs = require("node:fs");
for (const name of fs.readdirSync("dist/assets"))
  if (name.endsWith(".js")) console.log(fs.readFileSync("dist/assets/" + name, "utf8"));`;

test("values from code are locked and say why", async ({ studio }) => {
  const { page } = studio;
  await layer(studio, "Stack").click();
  await expect(studio.field("gap")).toHaveValue("16");
  await page.getByRole("treeitem", { name: "Set in code: gap" }).click();
  await expect(
    page.getByRole("button", { name: /^Gap is set in code, line \d+$/ }),
  ).toContainText("{gap}");
});

test("the files of the app are found and opened by name", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  const find = page.getByRole("combobox", { name: "Find a file" });
  const files = page.getByRole("listbox", { name: "Files" });
  await page.keyboard.press("Control+o");
  await expect(find).toBeFocused();
  // Named exports are as good as default ones, and nothing of node_modules is listed.
  await expect(
    files.getByRole("option", { name: "account.tsx" }),
  ).toBeVisible();
  const paths = app.git("ls-files", "*.tsx").split("\n").filter(Boolean);
  await expect(files.getByRole("option")).toHaveCount(paths.length + 1); // “New screen…”
  await find.fill("orders");
  await find.press("Enter");
  await expect(page.locator(".save-state")).toContainText("orders.tsx", {
    timeout: 60_000,
  });
  await expect(studio.layers().first()).toBeVisible({ timeout: 60_000 });
  expect(app.git("status", "--porcelain")).toBe("");
});

test("the assistant edits the app and looks at its screen", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  const chat = page.getByRole("log", { name: "Conversation" });
  const ask = async (text: string) => {
    const input = page.getByRole("textbox", { name: "Request" });
    await input.fill(text);
    await input.press("Enter");
  };
  await layer(studio, "Stack").click();
  await page.keyboard.press("Control+j");
  await ask("Take a screenshot at 480");
  await expect(chat).toContainText("a frame that is 480px wide", {
    timeout: 30_000,
  });
  // The app's stylesheet, data and components are in the picture, so it is not of one color.
  const picture = await page
    .getByRole("img", { name: /^Looked at/ })
    .evaluate(async (node) => {
      const image = node as HTMLImageElement;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      const colors = new Set(new Uint32Array(data.buffer));
      return { width: canvas.width, colors: colors.size };
    });
  expect(picture.width).toBe(480);
  expect(picture.colors).toBeGreaterThan(20);

  await ask("Make the gap larger");
  const review = page.getByRole("region", { name: "Ready for you to review" });
  await expect(review).toBeVisible({ timeout: 30_000 });
  expect(app.diff()).toEqual([]);
  await review.getByRole("button", { name: "Save" }).click();
  await expect
    .poll(app.diff)
    .toEqual([
      "-\t\t\t<Stack gap={16} padding={8}   width={360}>",
      "+\t\t\t<Stack gap={24} padding={8}   width={360}>",
    ]);
  await chat.getByRole("button", { name: "Undo this change" }).click();
  await expect.poll(app.diff).toEqual([]);
});

test("the app's own components have an inspector and a place in the palette", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await open(studio, "welcome");
  await expect(studio.screen().getByText("Next steps")).toBeVisible();
  await studio.click(studio.screen().getByText("Next steps"));
  await expect(studio.selection()).toHaveAttribute("data-layer", "Card");
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("What is next");
  await title.press("Enter");
  await expect
    .poll(app.diff)
    .toEqual([
      '-\t\t\t<Card title="Next steps">',
      '+\t\t\t<Card title="What is next">',
    ]);
  // The choices are those of its type.
  await studio.choose("tone", "loud");
  await expect
    .poll(app.diff)
    .toContain('+\t\t\t<Card title="What is next" tone="loud">');
  await expect(studio.screen().locator(".card-loud")).toBeVisible();

  // Its type says that `badge` takes elements, and its comment what for.
  await page
    .getByRole("button", { name: "Insert into badge", exact: true })
    .click();
  const find = page.getByRole("combobox", { name: "Find a component" });
  await find.fill("plan badge");
  await find.press("Enter");
  await expect
    .poll(app.diff)
    .toEqual([
      "+import PlanBadge from '#app/components/plan-badge.js'",
      '-\t\t\t<Card title="Next steps">',
      '+\t\t\t<Card title="What is next" tone="loud" badge={<PlanBadge plan="Team" />}>',
    ]);
  await expect(studio.screen().locator("h2 .badge")).toBeVisible();
  await studio.button("Undo").click();
  await expect.poll(app.diff).toHaveLength(2);

  await page.getByRole("tab", { name: "Components" }).click();
  await expect(
    page.getByRole("region", { name: "Cards" }).getByRole("button"),
  ).toHaveText(["Card", "Loud card"]);
  await page.getByRole("tab", { name: "Layers" }).click();
  await studio.selectLayer(0);
  await page.getByRole("tab", { name: "Components" }).click();
  await page.getByRole("button", { name: "Insert Plan badge" }).click();
  await expect
    .poll(app.diff)
    .toEqual([
      "+import PlanBadge from '#app/components/plan-badge.js'",
      '-\t\t\t<Card title="Next steps">',
      '+\t\t\t<Card title="What is next" tone="loud">',
      '+\t\t\t<PlanBadge plan="Team" />',
    ]);
  await expect(studio.screen().locator(".badge")).toHaveText("Team · 1 seat");
  // It is selected. The configuration hides one of its properties.
  await expect(studio.field("seats")).toBeVisible();
  await expect(page.locator(".inspector")).toContainText("Plan");
  await expect(page.locator(".inspector")).not.toContainText("Trial");
  await studio.field("seats").fill("3");
  await studio.field("seats").press("Enter");
  await expect
    .poll(app.diff)
    .toContain('+\t\t\t<PlanBadge plan="Team" seats={3} />');
  await expect(studio.screen().locator(".badge")).toHaveText("Team · 3 seats");
});

test("the inspector follows the types of the app while Studio is open", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  const card = join(app.root, "src/components/card.tsx");
  const write = (from: string, to: string) => {
    const code = readFileSync(card, "utf8");
    expect(code).toContain(from);
    writeFileSync(card, code.replace(from, to));
  };
  await open(studio, "welcome");
  await studio.click(studio.screen().getByText("Next steps"));
  await expect(studio.selection()).toHaveAttribute("data-layer", "Card");
  await expect(studio.field("level")).toHaveCount(0);
  write("title: string\n", "title: string\n\tlevel?: number\n");
  // The selection stays, and so does the page.
  await expect(studio.field("level")).toBeVisible({ timeout: 30_000 });
  await expect(studio.selection()).toHaveAttribute("data-layer", "Card");
  await studio.field("level").fill("2");
  await studio.field("level").press("Enter");
  const screen = join(app.root, "src/screens/welcome.tsx");
  await expect
    .poll(() => readFileSync(screen, "utf8"))
    .toContain('<Card title="Next steps" level={2}>');

  // A file that did not exist when Studio started.
  const added = join(app.root, "src/components/hint.tsx");
  try {
    writeFileSync(
      added,
      "export const Hint = ({ words }: { words: string }) => <em>{words}</em>\n",
    );
    const code = readFileSync(screen, "utf8");
    writeFileSync(
      screen,
      "import { Hint } from '#app/components/hint.js'\n" +
        code.replace(
          "\t\t</main>",
          '\t\t\t<Hint words="New here" />\n\t\t</main>',
        ),
    );
    await expect(studio.screen().getByText("New here")).toBeVisible();
    await studio.click(studio.screen().getByText("New here"));
    await expect(
      page.getByRole("textbox", { name: "Words", exact: true }),
    ).toHaveValue("New here", { timeout: 30_000 });
  } finally {
    rmSync(added, { force: true });
  }
});

test("objects, lists and functions follow the types of a component", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  const screen = join(app.root, "src/screens/welcome.tsx");
  const added = join(app.root, "src/components/plan.tsx");
  const written = () => readFileSync(screen, "utf8");
  try {
    writeFileSync(
      added,
      `type Step = { label: string; tone?: 'calm' | 'loud'; done?: boolean }
type Props = {
  steps: Step[]
  /** What the plan is about. */
  about?: { owner: string; tags?: string[] }
  columns?: 1 | 2 | 3
  /**
   * How far it is.
   * @min 0
   * @max 100
   */
  progress?: number
  /** @deprecated Use tone instead. */
  loud?: boolean
  onPick?: (step: Step) => void
}
export function Plan({ steps, about, columns = 1, progress = 0 }: Props) {
  return (
    <ol data-columns={columns}>
      {steps.map((s) => <li key={s.label}>{s.label}</li>)}
      <li>{about?.owner ?? 'Nobody'} {progress}%</li>
    </ol>
  )
}
`,
    );
    writeFileSync(
      screen,
      "import { Plan } from '#app/components/plan.js'\n" +
        written().replace(
          "\t\t</main>",
          `\t\t\t<Plan
\t\t\t\tsteps={[
\t\t\t\t\t{ label: 'Design' }, // first
\t\t\t\t\t{ label: 'Build', done: true },
\t\t\t\t\t{ label: Date.name },
\t\t\t\t]}
\t\t\t\tonPick={() => undefined}
\t\t\t/>
\t\t</main>`,
        ),
    );
    await open(studio, "welcome");
    await studio.click(studio.screen().getByText("Design", { exact: true }));
    await expect(studio.selection()).toHaveAttribute("data-layer", "Plan");
    const steps = page.getByRole("group", { name: "Steps", exact: true });
    await expect(steps).toBeVisible({ timeout: 30_000 });

    // A field of an item, one that it does not have yet, and one that code decides.
    const label = page.getByRole("textbox", { name: "steps item 1 label" });
    await label.fill("Draw");
    await label.press("Enter");
    await expect.poll(written).toContain("{ label: 'Draw' }, // first");
    await page.getByRole("button", { name: "Add to steps item 1" }).click();
    await page.getByRole("menuitem", { name: "Tone" }).click();
    await expect
      .poll(written)
      .toMatch(/\{ label: 'Draw', tone: ["']calm["'] \}, \/\/ first/);
    await expect(
      steps.getByRole("button", { name: /Steps item 3 label is set in code/ }),
    ).toBeVisible();

    // Items move with their comments and with what code computes in them.
    await page.getByRole("button", { name: "Move steps item 3 up" }).click();
    await expect
      .poll(written)
      .toMatch(/label: Date\.name \},\s+\{ label: 'Build', done: true \},\n/);
    await page.getByRole("button", { name: "Remove steps item 3" }).click();
    await expect.poll(written).not.toContain("Build");
    await page
      .getByRole("button", { name: "Add to steps", exact: true })
      .click();
    await expect.poll(written).toMatch(/\{ label: (""|'') \},\n/);

    // An object begins with what it needs.
    await page.getByRole("button", { name: "Set about" }).click();
    const owner = page.getByRole("textbox", { name: "about owner" });
    await owner.fill("Ada");
    await owner.press("Enter");
    await expect.poll(written).toMatch(/about=\{\{ owner: ["']Ada["'] \}\}/);
    await expect(studio.screen().getByText("Ada 0%")).toBeVisible();

    // Numbers have the bounds of the type, and the comments are at hand.
    const progress = studio.field("progress");
    await progress.fill("120");
    await progress.press("Enter");
    await expect(page.getByRole("alert")).toHaveText(
      "Use a number from 0 to 100.",
    );
    await progress.fill("60");
    await progress.press("Enter");
    await expect.poll(written).toContain("progress={60}");
    await page.getByRole("button", { name: "About Progress" }).click();
    await expect(page.getByText("How far it is.")).toBeVisible();
    await expect(page.getByText("Use tone instead.")).toBeVisible();
    await page.getByRole("combobox", { name: "Columns", exact: true }).click();
    await page.getByRole("option", { name: "3" }).click();
    await expect.poll(written).toContain("columns={3}");
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/structure.png` });

    await page
      .getByRole("button", { name: /^On pick is handled in code, line/ })
      .click();
    await expect(page.locator(".code")).toBeVisible();
  } finally {
    rmSync(added, { force: true });
  }
});

test("Studio opens before it has read the types, and remembers them", async ({
  app,
  page,
}) => {
  const server = process.env.NOX_STUDIO_SERVER ?? built("nox-studio-server");
  const cache = join(app.root, ".nox-studio/components.json");
  rmSync(cache, { force: true });
  const info = async (url: string) =>
    (await (await fetch(new URL("/__nox/app", url))).json()) as {
      reading?: boolean;
      project: { components: { name: string }[] };
    };
  let studio = await app.start(server);
  try {
    const first = await info(studio.url);
    expect(first).toMatchObject({ reading: true, project: { components: [] } });
    await page.goto(studio.url);
    await page.getByRole("tab", { name: "Components" }).click();
    await expect(
      page.getByRole("button", { name: "Insert Plan badge" }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/^Reading/)).toHaveCount(0);
    await expect.poll(() => existsSync(cache)).toBe(true);
  } finally {
    await studio.stop();
  }
  studio = await app.start(server);
  try {
    const again = await info(studio.url);
    expect(again.reading).toBeUndefined();
    expect(again.project.components.map((c) => c.name)).toContain("PlanBadge");
  } finally {
    await studio.stop();
  }
});

test("a screen that needs properties gets them from Studio, and not from its file", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await open(studio, "invoice");
  const notice = page
    .getByRole("alert")
    .filter({ hasText: "could not render" });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "Preview states…" }).click();
  const dialog = page.getByRole("dialog", { name: "Preview states" });
  await expect(dialog).toContainText(
    "invoice: { number: string; lines: Line[]; }",
  );
  const json = dialog.getByRole("textbox", { name: "Props as JSON" });
  await expect(json).toHaveValue('{\n  "invoice": null\n}');
  await json.fill("{ invoice }");
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await json.fill(
    '{ "invoice": { "number": "R-7", "lines": [{ "name": "Paper", "price": 4 }, { "name": "Ink", "price": 9 }] } }',
  );
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(dialog).not.toBeVisible();
  const screen = studio.screen();
  await expect(screen.getByText("Invoice R-7")).toBeVisible();
  await expect(screen.getByText("Total: 13")).toBeVisible();
  await expect(notice).not.toBeVisible();
  // They are there again after a reload, and only on this machine.
  await page.reload();
  await expect(screen.getByText("Invoice R-7")).toBeVisible({
    timeout: 60_000,
  });

  // A second situation, next to the first.
  const toolbar = page.getByRole("toolbar", { name: "Studio" });
  const state = (name: string) =>
    toolbar.getByRole("button", { name: `Preview state: ${name}` });
  await state("Default").click();
  await page.getByRole("menuitem", { name: "Edit states…" }).click();
  await dialog.getByRole("button", { name: "Add state" }).click();
  const name = dialog.getByRole("textbox", { name: "Name of the state" });
  await expect(name).toHaveValue("Empty");
  await name.fill("Default");
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Two states");
  await name.fill("Empty");
  await json.fill('{ "invoice": { "number": "R-8", "lines": [] } }');
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/states-dialog.png` });
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(screen.getByText("Total: 0")).toBeVisible();
  await state("Empty").click();
  await page.getByRole("menuitemcheckbox", { name: "Default" }).click();
  await expect(screen.getByText("Total: 13")).toBeVisible();

  await state("Default").click();
  await page.getByRole("menuitemcheckbox", { name: "Compare states" }).click();
  await expect(page.locator(".art")).toHaveCount(2);
  await expect(studio.screen(0).getByText("Total: 13")).toBeVisible();
  await expect(studio.screen(1).getByText("Total: 0")).toBeVisible();
  const label = page.getByRole("button", { name: /^Empty .*select frame$/ });
  await label.click();
  await expect(state("Empty")).toBeVisible();
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/states.png` });
  // An edit in one of them is in all.
  await studio.screen(1).getByText("Invoice R-8").click();
  await page.keyboard.press("Escape");
  await studio.field("padding").fill("20");
  await studio.field("padding").press("Enter");
  await expect.poll(() => app.diff().join()).toContain("padding={20}");
  await page.getByRole("button", { name: "Close frame of Default" }).click();
  await expect(page.locator(".art")).toHaveCount(1);
  await expect(screen.getByText("Total: 0")).toBeVisible();

  // The setup can render the screen on its own, and the state is still what it gets.
  const setup = app.read("studio/setup.tsx").replace(
    "screens: {",
    `screens: {
		'src/screens/invoice.tsx': {
			render: ({ Screen, props }) => (
				<Screen note={\`Passed: \${Object.keys(props)}\`} invoice={{ number: 'S-1', lines: [] }} />
			),
		},`,
  );
  writeFileSync(join(app.root, "studio/setup.tsx"), setup);
  // Vite loads the page again by itself. Doing that here as well would abort one of the two.
  await expect(screen.getByText("Passed: invoice")).toBeVisible({
    timeout: 60_000,
  });
  await expect(screen.getByText("Invoice R-8")).toBeVisible();
  await state("Empty").click();
  await page.getByRole("menuitemcheckbox", { name: "As set up" }).click();
  await expect(screen.getByText("Invoice S-1")).toBeVisible();
  expect(app.git("status", "--porcelain")).not.toContain("preview-states");
});

test("new code is written as the formatter of the app would, also after its settings change", async ({
  app,
  studio,
}) => {
  const { page } = studio;
  await open(studio, "orders");
  const read = () => app.read("src/screens/orders.tsx");
  const before = read();
  const insert = async () => {
    await studio.layers().first().click();
    await page.keyboard.press("/");
    const find = page.getByRole("combobox", { name: "Find a component" });
    await find.fill("tabs");
    await page.keyboard.press("Enter");
  };
  await insert();
  await expect.poll(read).toContain("\t{ id: 'one', label: 'One' },");
  expect(read()).toContain('aria-label="Views"');
  await studio.button("Undo").click();
  await expect.poll(read).toBe(before);

  const settings = {
    useTabs: true,
    semi: false,
    singleQuote: true,
    jsxSingleQuote: true,
    bracketSpacing: false,
    trailingComma: "none",
  };
  writeFileSync(join(app.root, ".prettierrc.json"), JSON.stringify(settings));
  const known = async () =>
    (await (await fetch(new URL("/__nox/app", page.url()))).json()).format;
  await expect.poll(known).toMatchObject({
    default: { jsxSingleQuote: true, trailingComma: "none" },
  });
  await insert();
  await expect
    .poll(read)
    .toMatch(
      /\t\{id: 'one', label: 'One'\},\n\t+\{id: 'two', label: 'Two'\}\n/,
    );
  expect(read()).toContain("aria-label='Views'");
});

test("another version of Nox is offered as it is, and the difference is explained", async ({
  app,
  page,
}) => {
  test.skip(!!process.env.NOX_VERSION, "It changes the files of this Nox.");
  const nox = join(app.root, "node_modules/@lesomnus/nox/dist");
  const shipped = join(nox, "catalog.json");
  const [catalog, code] = [shipped, join(nox, "index.js")].map((file) =>
    readFileSync(file, "utf8"),
  );
  const server = process.env.NOX_STUDIO_SERVER ?? built("nox-studio-server");
  const show = async () => {
    const { url, stop } = await app.start(server);
    await page.goto(url);
    await expect(page.getByRole("treeitem").first()).toBeVisible({
      timeout: 60_000,
    });
    await page.getByRole("tab", { name: "Components" }).click();
    return stop;
  };
  const insert = (name: string) =>
    page.getByRole("button", { name: `Insert ${name}`, exact: true });
  try {
    // It brings a catalog without one component, and with a property that this Studio never saw.
    const theirs = JSON.parse(catalog);
    const not = (name: string) => (c: { name: string }) => c.name !== name;
    theirs.components = theirs.components.filter(not("SplitLayout"));
    theirs.presets = theirs.presets.filter(not("SplitLayout"));
    theirs.components
      .find((c: { name: string }) => c.name === "Text")
      .fields.push({ name: "rotate", kind: "number", signed: true });
    writeFileSync(shipped, JSON.stringify(theirs));
    let stop = await show();
    await expect(insert("Button")).toBeVisible();
    await expect(insert("Split layout")).toHaveCount(0);
    await page.getByRole("tab", { name: "Layers" }).click();
    await page
      .getByRole("treeitem")
      .filter({ hasText: /^Text/ })
      .first()
      .click();
    const more = page.getByRole("button", { name: "More behavior properties" });
    await more.click();
    await page.getByRole("spinbutton", { name: "rotate" }).fill("3");
    await page.getByRole("spinbutton", { name: "rotate" }).press("Enter");
    await expect.poll(() => app.diff().join()).toContain("rotate={3}");
    await stop();
    app.git("checkout", "--quiet", ".");

    // An older one has no catalog, and lacks a component.
    rmSync(shipped);
    const without = code.replace(/[\w$]+ as SplitLayout,/, "");
    expect(without).not.toBe(code);
    writeFileSync(join(nox, "index.js"), without);
    stop = await show();
    await expect(insert("Split layout")).toHaveCount(0);
    await page
      .getByRole("button", { name: /issues?/i })
      .first()
      .click();
    await expect(
      page.getByText(
        /of this app lacks SplitLayout\. Studio does not offer it\./,
      ),
    ).toBeVisible();
    await stop();
  } finally {
    writeFileSync(shipped, catalog);
    writeFileSync(join(nox, "index.js"), code);
    app.git("checkout", "--quiet", ".");
  }
});

test("another agent finds the Studio of the app from any of its directories", async ({
  app,
  studio,
}) => {
  await expect(studio.layers().first()).toBeVisible();
  const cwd = join(app.root, "src/screens");
  const text = execFileSync("node", [app.cli, "mcp", "--config"], {
    cwd,
    encoding: "utf8",
  });
  const { command, args } = JSON.parse(text).mcpServers["nox-studio"];
  expect(args).toContain(realpathSync(app.root));
  const env = {
    ...(process.env as Record<string, string>),
    NOX_STUDIO_STATE_DIR: "",
    NOX_STUDIO_MCP: process.env.NOX_STUDIO_MCP ?? built("nox-studio-mcp"),
  };
  // By hand inside the app, and as its configuration says from anywhere.
  for (const how of [
    { command: "node", args: [app.cli, "mcp"], cwd },
    { command, args, cwd: tmpdir() },
  ]) {
    const client = new Client({ name: "test", version: "1" });
    await client.connect(new StdioClientTransport({ ...how, env }));
    try {
      const result = await client.callTool({
        name: "studio_documents",
        arguments: {},
      });
      expect(JSON.stringify(result.content)).toContain(
        "src/screens/account.tsx",
      );
    } finally {
      await client.close();
    }
  }
});
