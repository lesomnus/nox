import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { TailwindTheme } from "../src/state/tailwind";

const pixels = (value: string) => {
  const [, digits, unit] = /^(-?[\d.]+)(px|rem)?$/.exec(value.trim()) ?? [];
  if (digits === undefined || (!unit && Number(digits))) return;
  return +(Number(digits) * (unit === "rem" ? 16 : 1)).toFixed(4);
};
const lengths = (all: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(all).flatMap(([name, value]) => {
      const px = pixels(value);
      return px === undefined ? [] : [[name, px]];
    }),
  );
const weights = (all: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(all).flatMap(([name, value]) =>
      Number(value) ? [[name, Number(value)]] : [],
    ),
  );

/** Values that stay CSS, such as shadows. Those without a unit are numbers. */
const plainValues = (all: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(all).map(([name, text]): [string, string | number] => [
      name,
      Number.isNaN(Number(text)) ? text : Number(text),
    ]),
  );

/** Those of the project before the ones that come with Tailwind, which are hundreds. */
const ownFirst = (all: Record<string, string>, own: ReadonlySet<string>) =>
  Object.fromEntries(
    [true, false].flatMap((mine) =>
      Object.entries(all).filter(([name]) => own.has(name) === mine),
    ),
  );

const SKIPPED = /^(node_modules|dist|build|out|coverage|\..+)$/;
/** The style sheets of a project, but not without an end. */
async function styleSheets(root: string) {
  const found: string[] = [];
  let left = 3000;
  const visit = async (directory: string, depth: number) => {
    const entries = await readdir(directory, { withFileTypes: true }).catch(
      () => [],
    );
    for (const entry of entries) {
      if (--left < 0) return;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (depth && !SKIPPED.test(entry.name)) await visit(path, depth - 1);
      } else if (entry.name.endsWith(".css")) found.push(path);
    }
  };
  await visit(root, 8);
  return found.sort();
}

/** The variables of every `@theme` in a style sheet, in their order. */
export function themeVariables(css: string): [string, string][] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const found: [string, string][] = [];
  for (const match of text.matchAll(/@theme\b[^{;]*\{/g)) {
    let depth = 1;
    const start = match.index + match[0].length;
    let end = start;
    for (; end < text.length && depth; end++)
      depth += text[end] === "{" ? 1 : text[end] === "}" ? -1 : 0;
    // Keyframes are in there as well.
    const body = text
      .slice(start, end - 1)
      .replace(/@[^{]*\{([^{}]|\{[^{}]*\})*\}/g, "");
    for (const [, name, value] of body.matchAll(/(--[\w*-]+)\s*:\s*([^;]+)/g))
      found.push([name, value.trim().replace(/\s+/g, " ")]);
  }
  return found;
}

/** The theme is in CSS. `usual` is the one of the package itself. */
export function themeFromCss(
  sheets: readonly string[],
  usual?: string,
): TailwindTheme {
  const own = new Set(
    sheets
      .filter((css) => css !== usual)
      .flatMap(themeVariables)
      .map(([name]) => name.replace("--color-", "")),
  );
  const all = new Map<string, string>();
  for (const [name, value] of sheets.flatMap(themeVariables)) {
    if (value !== "initial") {
      all.set(name, value);
      continue;
    }
    const start = name.replace(/\*$/, "");
    for (const key of [...all.keys()])
      if (name.endsWith("*") ? key.startsWith(start) : key === name)
        all.delete(key);
  }
  /** A variable can stand for another one. */
  const resolve = (value: string, depth = 0): string => {
    const [, name] = /^var\((--[\w-]+)\)$/.exec(value) ?? [];
    const next = name && all.get(name);
    return next && depth < 5 ? resolve(next, depth + 1) : value;
  };
  const of = (space: string) =>
    Object.fromEntries(
      [...all].flatMap(([name, value]) => {
        const key = name.startsWith(space) ? name.slice(space.length) : "";
        return key && !key.includes("--") ? [[key, resolve(value)]] : [];
      }),
    );
  const texts = of("--text-");
  for (const name of Object.keys(texts))
    if (name.startsWith("shadow-")) delete texts[name];
  const prefix = sheets
    .map((css) =>
      /@import\s+["']tailwindcss["'][^;]*\bprefix\((\w+)\)/.exec(css),
    )
    .find(Boolean)?.[1];
  return {
    ...(prefix && { prefix: prefix + ":" }),
    step: pixels(resolve(all.get("--spacing") ?? "")),
    spacing: lengths(of("--spacing-")),
    sizes: lengths(of("--container-")),
    colors: ownFirst(
      {
        ...{ inherit: "inherit", current: "currentColor" },
        ...{ transparent: "transparent", ...of("--color-") },
      },
      own,
    ),
    text: lengths(texts),
    weights: weights(of("--font-weight-")),
    radius: lengths({
      ...(all.has("--radius") && { DEFAULT: all.get("--radius")! }),
      ...of("--radius-"),
    }),
    shadows: {
      ...(all.has("--shadow") && { DEFAULT: all.get("--shadow")! }),
      ...of("--shadow-"),
    },
    leading: plainValues(of("--leading-")),
    tracking: plainValues(of("--tracking-")),
  };
}

/** What the utilities of an app stand for, or undefined if that cannot be found out. */
export async function readTheme(
  root: string,
): Promise<TailwindTheme | undefined> {
  try {
    const from = createRequire(join(root, "package.json"));
    const own = from.resolve("tailwindcss/package.json");
    const files = [
      join(dirname(own), "theme.css"),
      ...(await styleSheets(root)),
    ];
    const sheets = await Promise.all(files.map((f) => readFile(f, "utf8")));
    return themeFromCss(sheets, sheets[0]);
  } catch {
    // The classes stay chips, and styles are inline as in any other app.
  }
}
