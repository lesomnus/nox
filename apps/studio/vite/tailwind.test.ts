import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readTheme, themeFromCss } from "./tailwind";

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
const pack = () =>
  write("node_modules/tailwindcss/package.json", '{ "version": "4.1.0" }');

describe("the theme of Tailwind", () => {
  it("comes from CSS", async () => {
    pack();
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

  it("starts with the colours of the project", async () => {
    pack();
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
  });

  it("is unknown without the package", async () => {
    expect(await readTheme(root)).toBeUndefined();
    expect(themeFromCss([]).step).toBeUndefined();
  });
});
