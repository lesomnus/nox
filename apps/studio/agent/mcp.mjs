#!/usr/bin/env node
// Runs the MCP adapter for the Studio of a project. `--root` names the project, or
// `--project-config` the file that Studio was started with as `--config`. Without them, it is the one
// around the current directory, or else the checkout this file is in. `--config` prints the entry for
// the configuration of an MCP client instead. Start it with `node`, with
// `npx nox-studio mcp`, or with `npm run --silent`: npm's own output would be in the way of the
// protocol.
import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { bundled } from "../package/programs.mjs";

const here = fileURLToPath(import.meta.url);
/** The checkout, or the package that Studio was installed from. */
const home = resolve(here, "../../../..");
const { env } = process;
const args = process.argv.slice(2);
// npm runs a script of a checkout there, wherever it was called.
const from =
  (env.npm_lifecycle_event === "studio:mcp" && env.INIT_CWD) || process.cwd();

/** Takes an option and its value out of the arguments. */
function take(name) {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args.splice(at, 2)[1];
}
const configs = ["ts", "mts", "js", "mjs"].map((e) => `nox-studio.config.${e}`);
const has = (directory, names) =>
  names.some((name) => existsSync(join(directory, name)));

/** The nearest directory with a configuration of Studio, or where Studio has run. */
function around(directory) {
  for (let at = directory; ; at = dirname(at)) {
    // A checkout can lie inside another project, such as a worktree.
    if (at === home || has(at, [...configs, ".nox-studio"])) return at;
    if (at === dirname(at)) return;
  }
}
/** What the configuration of a project says. It can name another root or state directory. */
async function project(directory, file) {
  const { load } = await import("../vite/load.mjs");
  const module = await load(new URL("../vite/project.ts", import.meta.url));
  return module.projectPlace(directory, file);
}
async function place(file) {
  if (file) return project(from, file);
  const named = take("--root");
  if (named) return { root: resolve(from, named) };
  const installed = home.split(sep).includes("node_modules");
  const directory = around(from) ?? (installed ? from : home);
  if (!has(directory, configs)) return { root: realpathSync(directory) };
  return project(directory);
}

async function main() {
  const config = args.indexOf("--config");
  if (config >= 0) args.splice(config, 1);
  const given = args.includes("--project-config");
  const file = take("--project-config");
  if (given && (!file || file.startsWith("--")))
    throw new Error("--project-config needs a file.");
  if (given && args.includes("--root"))
    throw new Error(
      "Name the project with --root or with --project-config, not both. The file says what the root is.",
    );
  const named = take("--state-dir") ?? env.NOX_STUDIO_STATE_DIR;
  // The state directory is all that the adapter needs to know.
  const { root, stateDir: own } =
    named && !file && config < 0
      ? { root: take("--root") ?? from, stateDir: undefined }
      : await place(file);
  const stateDir = named ? resolve(from, named) : own;
  if (config >= 0) {
    // The client can start it anywhere.
    // A file is read at every start, so what it says now is not part of the entry.
    const state = file ? named && stateDir : stateDir;
    const variables = {
      ...(state && { NOX_STUDIO_STATE_DIR: state }),
      ...(env.NOX_STUDIO_MCP && {
        NOX_STUDIO_MCP: resolve(from, env.NOX_STUDIO_MCP),
      }),
    };
    const entry = {
      command: "node",
      args: [
        here,
        ...(file
          ? ["--project-config", resolve(from, file)]
          : ["--root", root]),
        ...args,
      ],
      ...(Object.keys(variables).length && { env: variables }),
    };
    const servers = { mcpServers: { "nox-studio": entry } };
    return console.log(JSON.stringify(servers, null, 2));
  }
  const name =
    process.platform === "win32" ? "nox-studio-mcp.exe" : "nox-studio-mcp";
  const built =
    env.CARGO_TARGET_DIR || resolve(home, "apps/studio/server/target");
  const program =
    env.NOX_STUDIO_MCP ||
    bundled("nox-studio-mcp") ||
    resolve(built, "debug", name);
  if (!existsSync(program))
    throw new Error(
      `${program} does not exist. Start Studio once, which builds it, or set NOX_STUDIO_MCP.`,
    );
  const where = [
    "--root",
    root,
    ...(stateDir ? ["--state-dir", stateDir] : []),
  ];
  const child = spawn(program, [...where, ...args], { stdio: "inherit" });
  // The client closes standard input or sends one of these. The adapter then ends by itself.
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => child.kill(signal));
  child.on("error", (e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
  child.on("exit", (code) => process.exit(code ?? 1));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
