// @vitest-environment node
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { bundled, platform, platforms } from "../package/programs.mjs";

let home: string;
const name = "nox-studio-server";
const exe = process.platform === "win32" ? ".exe" : "";
const put = (platform: string) => {
  mkdirSync(join(home, platform), { recursive: true });
  const path = join(home, platform, name + exe);
  writeFileSync(path, "", { mode: 0o644 });
  return path;
};
beforeEach(() => void (home = mkdtempSync(join(tmpdir(), "nox-programs-"))));
afterEach(() => rmSync(home, { recursive: true, force: true }));

it("finds the program for this computer, and makes it one that runs", () => {
  put("other-cpu");
  expect(bundled(name, home)).toBeUndefined();
  const path = put(platform);
  expect(bundled(name, home)).toBe(path);
  if (process.platform !== "win32")
    expect(statSync(path).mode & 0o111).toBe(0o111);
  expect(platforms(home)).toEqual(["other-cpu", platform].sort());
});
it("has none in a checkout", () => {
  expect(platforms(join(home, "missing"))).toEqual([]);
  expect(bundled(name, join(home, "missing"))).toBeUndefined();
});
