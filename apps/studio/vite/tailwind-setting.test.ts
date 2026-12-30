// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveApp } from "./live-app";
import { tailwindOf, wantsTailwind } from "./tailwind-setting";

const entered = vi.hoisted(() => ({ count: 0 }));
vi.mock("./tailwind", async (original) => {
  entered.count++;
  return original();
});

let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "nox-setting-"));
  entered.count = 0;
  vi.resetModules();
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const write = (name: string, value: object | string) => {
  mkdirSync(dirname(join(root, name)), { recursive: true });
  const text = typeof value === "string" ? value : JSON.stringify(value);
  writeFileSync(join(root, name), text);
};
const needs = (devDependencies: Record<string, string>) =>
  write("package.json", { devDependencies });
const install = (version: string) => {
  needs({ tailwindcss: "*" });
  write("node_modules/tailwindcss/package.json", { version });
  write("node_modules/tailwindcss/theme.css", "@theme { --spacing: 4px; }");
};

it("is off unless the project or the environment asks for it", () => {
  const set = (NOX_STUDIO_TAILWIND?: string) => ({ NOX_STUDIO_TAILWIND });
  expect(wantsTailwind(undefined, set())).toBe(false);
  expect(wantsTailwind(true, set())).toBe(true);
  expect(wantsTailwind(true, set(""))).toBe(true);
  expect(wantsTailwind(undefined, set("1"))).toBe(true);
  expect(wantsTailwind(true, set("0"))).toBe(false);
  expect(() => wantsTailwind(true, set("yes"))).toThrow(/1 or 0/);
  expect(() => wantsTailwind("yes" as never, set())).toThrow(/true or false/);
});

it("finds the version of an app", async () => {
  expect(await tailwindOf(root)).toBeUndefined();
  needs({ vite: "8" });
  expect(await tailwindOf(root)).toBeUndefined();
  write("tailwind.config.js", "");
  expect(await tailwindOf(root)).toBe(3);
  needs({ "@tailwindcss/forms": "^0.5.0" });
  expect(await tailwindOf(root)).toBe(3);
  // Not installed, or where nobody finds it from here. Version 4 can have a configuration as well.
  needs({ "@tailwindcss/vite": "^4.1.0" });
  expect(await tailwindOf(root)).toBe(4);
  needs({ tailwindcss: "^3.4.0" });
  expect(await tailwindOf(root)).toBe(3);
  install("4.3.5");
  expect(await tailwindOf(root)).toBe(4);
});

describe("an app with Tailwind", () => {
  const open = async (tailwind?: boolean) => {
    const app = await LiveApp.open({
      screen: join(root, "a.tsx"),
      screens: () => [],
      request: { root, screens: [] },
      directory: join(root, "state"),
      tailwind,
    });
    const { info, writesClasses } = app;
    await app.close();
    return { ...info, writesClasses };
  };

  it("is left alone while the setting is off", async () => {
    install("4.3.5");
    const app = await open();
    expect(app).toMatchObject({ tailwind: true, writesClasses: false });
    expect(app.utilities).toBeUndefined();
    expect(app.notices).toEqual([]);
    expect(app.hint).toMatch(
      /uses Tailwind\. Studio writes styles, not classes\. .*experimental/,
    );
    expect(entered.count).toBe(0);
  });

  it("has its classes written with the setting", async () => {
    install("4.3.5");
    const app = await open(true);
    expect(app).toMatchObject({ tailwind: true, writesClasses: true });
    expect(app.utilities?.step).toBe(4);
    expect(app.hint).toBeUndefined();
    expect(entered.count).toBe(1);
  });

  it("is told once that version 3 is not supported", async () => {
    install("3.4.17");
    const app = await open(true);
    expect(app).toMatchObject({ tailwind: true, writesClasses: false });
    expect(app.notices).toEqual([
      "Tailwind 3 is not supported. Studio writes styles, not classes.",
    ]);
    expect(app.hint).toBeUndefined();
    // Without the setting there is nothing to switch on.
    const off = await open();
    expect(off.notices).toEqual([]);
    expect(off.hint).toMatch(/Tailwind 3, which Studio does not support/);
    expect(entered.count).toBe(0);
  });

  it("has no hint without Tailwind", async () => {
    write("package.json", {});
    expect(await open(true)).toMatchObject({
      ...{ tailwind: false, writesClasses: false, hint: undefined },
      notices: [],
    });
  });
});

it("knows whether the app has settings for the compiler", async () => {
  const open = async () => {
    const app = await LiveApp.open({
      screen: join(root, "a.tsx"),
      screens: () => [],
      request: { root, screens: [] },
      directory: join(root, "state"),
    });
    await app.close();
    return app.info.withoutConfig;
  };
  expect(await open()).toBe(true);
  write("tsconfig.json", "{}");
  expect(await open()).toBeUndefined();
});
