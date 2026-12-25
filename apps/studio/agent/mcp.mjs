#!/usr/bin/env node
// Runs the MCP adapter for the Studio of this checkout, whatever the current directory is.
// `--config` prints the entry for the configuration of an MCP client instead. Start it with
// `node`, or with `npm run --silent`: npm's own output would be in the way of the protocol.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(import.meta.url);
const root = resolve(here, "../../../..");
const { NOX_STUDIO_STATE_DIR: stateDir, CARGO_TARGET_DIR: target } =
  process.env;
const args = process.argv.slice(2);

if (args.includes("--config")) {
  const entry = {
    command: "node",
    args: [here],
    ...(stateDir && { env: { NOX_STUDIO_STATE_DIR: resolve(stateDir) } }),
  };
  console.log(JSON.stringify({ mcpServers: { "nox-studio": entry } }, null, 2));
} else {
  const name =
    process.platform === "win32" ? "nox-studio-mcp.exe" : "nox-studio-mcp";
  const built = target ?? resolve(root, "apps/studio/server/target");
  const program = process.env.NOX_STUDIO_MCP ?? resolve(built, "debug", name);
  if (!existsSync(program)) {
    console.error(
      `${program} does not exist. Run "npm run build:studio:server" first.`,
    );
    process.exit(1);
  }
  const child = spawn(program, ["--root", root, ...args], { stdio: "inherit" });
  // The client closes standard input or sends one of these. The adapter then ends by itself.
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => child.kill(signal));
  child.on("error", (e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
  child.on("exit", (code) => process.exit(code ?? 1));
}
