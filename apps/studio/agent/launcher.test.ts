import { execFileSync } from "node:child_process";
import {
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
