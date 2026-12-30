// @vitest-environment node
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { whyNotBuilt } from "./built-server";

let directory: string;
const exe = process.platform === "win32" ? ".exe" : "";
const put = (name: string, at: number, text = "") => {
  const path = join(directory, name);
  writeFileSync(path, text);
  utimesSync(path, at, at);
  return path;
};
beforeEach(() => {
  vi.stubEnv("NOX_STUDIO_SERVER", undefined);
  directory = mkdtempSync(join(tmpdir(), "nox built "));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true, force: true });
});
function build(at: number) {
  const sources = ["main.rs", "code of it.rs"].map((n) => put(n, 100));
  const notes = sources.map((path) => path.replaceAll(" ", "\\ ")).join(" ");
  for (const name of ["nox-studio-server", "nox-studio-mcp"]) {
    const program = put(name + exe, at);
    put(`${name}.d`, at, `${program.replaceAll(" ", "\\ ")}: ${notes}\n`);
  }
}

it("says what to do about an edit server that is missing or older than its sources", () => {
  expect(whyNotBuilt(directory)).toBe(
    "The edit server is not built: run npm run build:studio:server",
  );
  build(200);
  expect(whyNotBuilt(directory)).toBeUndefined();
  put("code of it.rs", 300);
  expect(whyNotBuilt(directory)).toMatch(
    /^The edit server is older than its sources .*: run npm run build:studio:server$/,
  );
  build(400);
  expect(whyNotBuilt(directory)).toBeUndefined();
  rmSync(join(directory, "main.rs"));
  expect(whyNotBuilt(directory)).toContain("older than its sources");
});
it("leaves a given edit server alone", () => {
  vi.stubEnv("NOX_STUDIO_SERVER", "/somewhere/nox-studio-server");
  expect(whyNotBuilt(directory)).toBeUndefined();
});
