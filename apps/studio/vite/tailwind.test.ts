import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Plugin, ResolvedConfig } from "vite";
import { readTheme, searchingIn, themeFromCss } from "./tailwind";

let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "nox-tailwind-"));
  write("package.json", "{}");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const write = (name: string, text: string) => {
  mkdirSync(dirname(join(root, name)), { recursive: true });
  writeFileSync(join(root, name), text);
};
const pack = (version: string) =>
  write("node_modules/tailwindcss/package.json", JSON.stringify({ version }));

it("has Tailwind look for classes in the app instead of in Studio", async () => {
  const seen: string[] = [];
  const plugin = (name: string): Plugin => ({
    name,
    configResolved: ({ root, base }) => void seen.push(name, root, base),
  });
  const plugins = (await searchingIn("/app", [
    [Promise.resolve(plugin("@tailwindcss/vite:scan")), false],
    plugin("other"),
  ])) as [[Plugin, false], Plugin];
  const config = { root: "/studio", base: "/" } as ResolvedConfig;
  for (const { configResolved } of [plugins[0][0], plugins[1]])
    if (typeof configResolved === "function")
      await configResolved.call({} as never, config);
  expect(seen).toEqual([
    ...["@tailwindcss/vite:scan", "/app", "/"],
    ...["other", "/studio", "/"],
  ]);
});

describe("the theme of Tailwind", () => {
  it("comes from CSS since version 4", async () => {
    pack("4.1.0");
    write(
      "node_modules/tailwindcss/theme.css",
      `@theme default {
  --color-red-500: oklch(63.7% 0.237 25.331);
  --spacing: 0.25rem;
  --container-md: 28rem;
  --text-lg: 1.125rem;
  --text-lg--line-height: calc(1.75 / 1.125);
  --text-shadow-sm: 0px 1px 0px black;
  --font-weight-bold: 700;
  --radius-md: 0.375rem;
  --shadow-md: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1);
  --leading-tight: 1.25;
  --tracking-tight: -0.025em;
}`,
    );
    write(
      "src/app.css",
      `@import "tailwindcss" prefix(tw);
/* @theme { --color-gone: red; } */
:root { --brand: #123; }
@theme inline {
  --color-*: initial;
  --color-brand: var(--color-ink);
  --color-ink: #112233;
  --spacing-gutter: 18px;
  @keyframes spin { to { rotate: 360deg; } }
  --text-huge: 5rem;
}`,
    );
    write("dist/old.css", "@theme { --color-old: red; }");
    expect(await readTheme(root)).toEqual({
      prefix: "tw:",
      step: 4,
      spacing: { gutter: 18 },
      sizes: { md: 448 },
      colors: {
        inherit: "inherit",
        current: "currentColor",
        transparent: "transparent",
        brand: "#112233",
        ink: "#112233",
      },
      text: { lg: 18, huge: 80 },
      weights: { bold: 700 },
      radius: { md: 6 },
      shadows: {
        md: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
      },
      leading: { tight: 1.25 },
      tracking: { tight: "-0.025em" },
    });
  });

  it("comes from the configuration before that", async () => {
    pack("3.4.0");
    // As much of the package as Studio uses.
    write(
      "node_modules/tailwindcss/loadConfig.js",
      "module.exports = (path) => require(path);",
    );
    write(
      "node_modules/tailwindcss/resolveConfig.js",
      "module.exports = (config) => config;",
    );
    write(
      "tailwind.config.cjs",
      `module.exports = { prefix: "tw-", theme: {
  spacing: { 0: "0px", 4: "1rem", px: "1px", half: "50%" },
  maxWidth: { 4: "1rem", md: "28rem" },
  colors: { white: "#fff", red: { DEFAULT: "#f00", 500: "rgb(1 2 3 / <alpha-value>)" }, ink: ({ opacityValue }) => "rgb(var(--ink) / " + opacityValue + ")", deep: { 1: () => "teal" }, odd: () => 1, bad: (o) => o.a.b },
  fontSize: { lg: ["1.125rem", { lineHeight: "1.75rem" }] },
  fontWeight: { bold: "700" },
  borderRadius: { DEFAULT: "0.25rem", full: "9999px" },
  boxShadow: { DEFAULT: "0 1px 3px #0001", none: "none" },
  lineHeight: { tight: "1.25", 6: "1.5rem" },
  letterSpacing: { tight: "-0.025em" },
} };`,
    );
    expect(await readTheme(root)).toEqual({
      prefix: "tw-",
      spacing: { 0: 0, 4: 16, px: 1 },
      sizes: { md: 448 },
      sizesForMax: true,
      colors: {
        white: "#fff",
        red: "#f00",
        "red-500": "rgb(1 2 3)",
        ink: "rgb(var(--ink) / 1)",
        "deep-1": "teal",
      },
      text: { lg: 18 },
      weights: { bold: 700 },
      radius: { DEFAULT: 4, full: 9999 },
      shadows: { DEFAULT: "0 1px 3px #0001", none: "none" },
      leading: { 6: "1.5rem", tight: 1.25 },
      tracking: { tight: "-0.025em" },
    });
  });

  it("starts with the colours of the project", async () => {
    pack("4.1.0");
    write(
      "node_modules/tailwindcss/theme.css",
      "@theme default { --color-red-500: red; --color-white: #fff; }",
    );
    write(
      "src/app.css",
      "@theme { --color-brand: #123; --color-white: snow; --color-ink: #456; }",
    );
    const names = async () => Object.keys((await readTheme(root))!.colors);
    expect((await names()).slice(0, 3)).toEqual(["white", "brand", "ink"]);
    expect(await names()).toContain("red-500");

    pack("3.4.0");
    write(
      "node_modules/tailwindcss/loadConfig.js",
      "module.exports = (path) => require(path);",
    );
    write(
      "node_modules/tailwindcss/resolveConfig.js",
      `module.exports = ({ theme }) => ({ theme: {
        colors: { white: "#fff", red: { 500: "red" }, ...theme.extend.colors },
      } });`,
    );
    write(
      "tailwind.config.cjs",
      `module.exports = { theme: { extend: { colors: { brand: { DEFAULT: "#123", soft: "#abc" } } } } };`,
    );
    expect(await names()).toEqual(["brand", "brand-soft", "white", "red-500"]);
  });

  it("is unknown without the package", async () => {
    expect(await readTheme(root)).toBeUndefined();
    expect(themeFromCss([]).step).toBeUndefined();
  });
});
