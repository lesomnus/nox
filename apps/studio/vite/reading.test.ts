import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { resolveConfig } from "vite";
import { afterAll, beforeAll, expect, test } from "vitest";
import { DENIED, linkedPackages, mayRead } from "./reading";

let base = "";
const put = (path: string, text = "") => {
  mkdirSync(dirname(join(base, path)), { recursive: true });
  writeFileSync(join(base, path), text);
};
beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "nox-reading-")));
  for (const path of [
    "app/src/a.tsx",
    "app/.env",
    "app/.env.local",
    "app/src/.env.production",
    "app/key.pem",
    "app/.git/config",
    "app/.nox-studio/agent.json",
    "app/node_modules/.cache/tool/secret.json",
    "app/node_modules/.cache/nox-studio/nox-1/index.js",
    "app/node_modules/pkg/index.js",
    "store/node_modules/other/index.js",
    "store/node_modules/other/.env",
    "secret.txt",
    "ui/src/b.tsx",
    "notes/c.md",
  ])
    put(path);
  put(
    "app/package.json",
    `{ "dependencies": { "@acme/ui": "*", "pkg": "1" } }`,
  );
  put("ui/package.json", `{ "name": "@acme/ui" }`);
  mkdirSync(join(base, "app/node_modules/@acme"), { recursive: true });
  symlinkSync(join(base, "ui"), join(base, "app/node_modules/@acme/ui"));
  symlinkSync(join(base, "secret.txt"), join(base, "app/src/link.txt"));
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

test("a screen gets the files of its project and no secret", async () => {
  const config = await resolveConfig(
    {
      configFile: false,
      root: join(base, "app"),
      server: { fs: { allow: [join(base, "app")], deny: DENIED } },
    },
    "serve",
  );
  const may = (path: string, imported = false) =>
    mayRead(config, join(base, path), imported);
  expect(may("app/src/a.tsx")).toBe(true);
  expect(may("app/node_modules/pkg/index.js")).toBe(true);
  expect(may("app/node_modules/.cache/nox-studio/nox-1/index.js")).toBe(true);
  for (const path of [
    "app/.env",
    "app/.env.local",
    "app/src/.env.production",
    "app/key.pem",
    "app/.git/config",
    "app/.nox-studio/agent.json",
    "app/node_modules/.cache/tool/secret.json",
    "app/src/link.txt",
    "secret.txt",
    "notes/c.md",
    "store/node_modules/other/.env",
  ]) {
    expect(may(path), path).toBe(false);
    expect(may(path, true), path).toBe(false);
  }
  // A package that an import found in the place that all projects share.
  expect(may("store/node_modules/other/index.js")).toBe(false);
  expect(may("store/node_modules/other/index.js", true)).toBe(true);
});

test("a package of the same workspace belongs to the app", () => {
  expect(linkedPackages(join(base, "app"))).toEqual([join(base, "ui")]);
});
