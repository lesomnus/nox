import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const launcher = fileURLToPath(new URL("mcp.mjs", import.meta.url));
const checkout = resolve(launcher, "../../../..");
let app: string;
beforeEach(() => {
  app = realpathSync(mkdtempSync(join(tmpdir(), "nox-launcher-")));
  mkdirSync(join(app, "src/deep"), { recursive: true });
});
afterEach(() => rmSync(app, { recursive: true, force: true }));

function entry(
  cwd: string,
  env: Record<string, string> = {},
  ...args: string[]
) {
  const text = execFileSync("node", [launcher, "--config", ...args], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      NOX_STUDIO_STATE_DIR: "",
      NOX_STUDIO_MCP: "",
      ...env,
    },
  });
  return JSON.parse(text).mcpServers["nox-studio"];
}

it("means the project around the current directory", () => {
  mkdirSync(join(app, ".nox-studio"));
  expect(entry(join(app, "src/deep"))).toEqual({
    command: "node",
    args: [launcher, "--root", app],
  });
});

it("reads another root and state directory from the project's configuration", () => {
  writeFileSync(
    join(app, "nox-studio.config.mjs"),
    'export default { root: "src", stateDir: "state" };\n',
  );
  expect(entry(join(app, "src/deep"))).toEqual({
    command: "node",
    args: [launcher, "--root", join(app, "src")],
    env: { NOX_STUDIO_STATE_DIR: join(app, "state") },
  });
}, 20_000);

/** Where the adapter looks, as the launcher tells it. */
function place(cwd: string, ...args: string[]) {
  const program = join(app, "adapter.mjs");
  writeFileSync(
    program,
    "#!/usr/bin/env node\nconsole.log(JSON.stringify(process.argv.slice(2)));\n",
  );
  chmodSync(program, 0o755);
  const env = { ...process.env, NOX_STUDIO_STATE_DIR: "" };
  const text = execFileSync("node", [launcher, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...env, NOX_STUDIO_MCP: program },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return JSON.parse(text);
}

// Windows runs no script as a program.
it.skipIf(process.platform === "win32")(
  "finds the Studio that runs with a configuration of another name",
  () => {
    mkdirSync(join(app, "studio/.nox-studio"), { recursive: true });
    const file = join(app, "studio/custom.config.mjs");
    writeFileSync(file, "export default {};\n");
    const named = ["--project-config", "studio/custom.config.mjs"];
    expect(place(app, ...named, "--label", "A")).toEqual([
      "--root",
      join(app, "studio"),
      "--label",
      "A",
    ]);

    // The client can start the entry anywhere, and the file can change until then.
    const printed = entry(app, {}, ...named, "--label", "A");
    expect(printed).toEqual({
      command: "node",
      args: [launcher, "--project-config", file, "--label", "A"],
    });
    writeFileSync(file, 'export default { root: "..", stateDir: "state" };\n');
    expect(place(tmpdir(), ...printed.args.slice(1))).toEqual([
      ...["--root", app, "--state-dir", join(app, "studio/state")],
      ...["--label", "A"],
    ]);
    // Who names the state directory means that one.
    expect(place(app, ...named, "--state-dir", "other")).toEqual([
      ...["--root", app, "--state-dir", join(app, "other")],
    ]);
  },
  60_000,
);

it("refuses a configuration that is not there, and two projects at once", () => {
  const file = join(app, "gone.config.ts");
  const run = (...args: string[]) => {
    try {
      entry(app, {}, ...args);
    } catch (e) {
      return String((e as { stderr?: unknown }).stderr);
    }
  };
  expect(run("--project-config", "gone.config.ts")).toContain(
    `${file} does not exist.`,
  );
  expect(run("--project-config")).toContain("--project-config needs a file");
  expect(run("--root", ".", "--project-config", "a.ts")).toContain("not both");
}, 60_000);

it("tells the versions, and takes the ports that the configuration takes", () => {
  const cli = fileURLToPath(new URL("../package/cli.mjs", import.meta.url));
  const run = (...args: string[]) =>
    spawnSync("node", [cli, ...args], { cwd: app, encoding: "utf8" });
  const nox = join(app, "node_modules/@lesomnus/nox");
  expect(run("--version").stdout).toMatch(/^nox-studio \d+\.\d+\.\d+\S*\n$/);
  mkdirSync(join(nox, "dist"), { recursive: true });
  writeFileSync(join(nox, "dist/index.js"), "");
  writeFileSync(join(nox, "package.json"), '{ "version": "0.1.5" }');
  expect(run("--version").stdout).toMatch(/\n@lesomnus\/nox 0\.1\.5\n$/);

  for (const port of ["65536", "-1", "6010.5", "a"]) {
    const { status, stderr } = run(`--port=${port}`);
    expect(status).toBe(1);
    expect(stderr).toContain(
      `--port takes a whole number from 0 to 65535, and not "${port}".`,
    );
  }
  // These get as far as the app, whose Nox has nothing.
  for (const port of ["0", "65535"])
    expect(run(`--port=${port}`).stderr).toContain("Studio itself is made of");
}, 60_000);

it("follows npm to where the script was called, and an explicit root", () => {
  mkdirSync(join(app, ".nox-studio"));
  const npm = { npm_lifecycle_event: "studio:mcp", INIT_CWD: app };
  expect(entry(checkout, npm).args).toEqual([launcher, "--root", app]);
  const named = entry(checkout, {}, "--root", join(app, "src"));
  expect(named.args).toEqual([launcher, "--root", join(app, "src")]);
});

it("means the checkout where there is no project", () => {
  expect(entry(app).args).toEqual([launcher, "--root", checkout]);
});
