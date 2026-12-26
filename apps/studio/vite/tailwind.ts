import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Plugin, PluginOption, ResolvedConfig } from "vite";
import type { TailwindTheme } from "../src/state/tailwind";

/** The files that decide about the theme. */
export const isThemeFile = (file: string) =>
  /\.css$|(^|\/)tailwind\.config\.[cm]?[jt]s$/.test(file);

/** Where the theme can be, also if it is not there yet. Vite follows the style sheets it serves. */
export const themeFiles = (root: string) =>
  ["js", "cjs", "mjs", "ts"].map((e) => join(root, `tailwind.config.${e}`));

const pixels = (value: unknown) => {
  const [, digits, unit] =
    /^(-?[\d.]+)(px|rem)?$/.exec(String(value).trim()) ?? [];
  if (digits === undefined || (!unit && Number(digits))) return;
  return +(Number(digits) * (unit === "rem" ? 16 : 1)).toFixed(4);
};
const lengths = (all: Record<string, unknown> | undefined) =>
  Object.fromEntries(
    Object.entries(all ?? {}).flatMap(([name, value]) => {
      // A size of text can come with its line height.
      const px = pixels(Array.isArray(value) ? value[0] : value);
      return px === undefined ? [] : [[name, px]];
    }),
  );
const weights = (all: Record<string, unknown> | undefined) =>
  Object.fromEntries(
    Object.entries(all ?? {}).flatMap(([name, value]) =>
      Number(value) ? [[name, Number(value)]] : [],
    ),
  );

/** Values that stay CSS, such as shadows. Those without a unit are numbers. */
const plainValues = (all: Record<string, unknown> | undefined) =>
  Object.fromEntries(
    Object.entries(all ?? {}).flatMap(([name, value]) => {
      const text = Array.isArray(value) ? value.join(", ") : value;
      if (typeof text !== "string" && typeof text !== "number") return [];
      const number = Number(text);
      return [[name, Number.isNaN(number) ? String(text) : number]];
    }),
  );
const shadowsOf = (all: Record<string, unknown> | undefined) =>
  Object.fromEntries(
    Object.entries(plainValues(all)).map(([name, css]) => [name, String(css)]),
  );

/** The colour that a function of the configuration returns for no transparency. */
function called(color: (options: object) => unknown) {
  try {
    const css = color({ opacityValue: "1" });
    return typeof css === "string" ? css : undefined;
  } catch {
    // It wants something else. The class then stays a chip.
  }
}
/** Those of the project before the ones that come with Tailwind, which are hundreds. */
const ownFirst = (all: Record<string, string>, own: ReadonlySet<string>) =>
  Object.fromEntries(
    [true, false].flatMap((mine) =>
      Object.entries(all).filter(([name]) => own.has(name) === mine),
    ),
  );
/** Nested colours as `red-500`. */
function flat(colors: object, prefix = ""): [string, string][] {
  return Object.entries(colors).flatMap(([key, given]): [string, string][] => {
    const value = typeof given === "function" ? called(given) : given;
    const name =
      key === "DEFAULT" && prefix ? prefix : prefix ? `${prefix}-${key}` : key;
    if (typeof value === "string")
      return value.includes("<alpha-value>")
        ? [[name, value.replace(/\s*\/\s*<alpha-value>/, "")]]
        : [[name, value]];
    return value && typeof value === "object" ? flat(value, name) : [];
  });
}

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

/** Version 4 has its theme in CSS. `usual` is the one of the package itself. */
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
      ...(all.has("--radius") && { DEFAULT: all.get("--radius") }),
      ...of("--radius-"),
    }),
    shadows: shadowsOf({
      ...(all.has("--shadow") && { DEFAULT: all.get("--shadow") }),
      ...of("--shadow-"),
    }),
    leading: plainValues(of("--leading-")),
    tracking: plainValues(of("--tracking-")),
  };
}

/** Before that, a module had it. */
function themeFromConfig(root: string, from: NodeJS.Require): TailwindTheme {
  const path = themeFiles(root).find(existsSync);
  const plain = <T>(module: { default?: T } & T): T => module.default ?? module;
  const resolveConfig = plain(from("tailwindcss/resolveConfig"));
  const loadConfig = plain(from("tailwindcss/loadConfig"));
  // It may have changed since the last time.
  if (path) delete from.cache[path];
  const config = path ? plain(loadConfig(path)) : { content: [] };
  const { theme = {}, prefix } = resolveConfig(config);
  const added = [config.theme?.colors, config.theme?.extend?.colors];
  const own = new Set(
    added.flatMap((colors) =>
      colors && typeof colors === "object"
        ? flat(colors).map(([name]) => name)
        : [],
    ),
  );
  const spacing = lengths(theme.spacing);
  const sizes = Object.fromEntries(
    Object.entries(lengths(theme.maxWidth)).filter(
      ([name]) => !Object.hasOwn(spacing, name),
    ),
  );
  return {
    ...(typeof prefix === "string" && prefix && { prefix }),
    spacing,
    sizes,
    sizesForMax: true,
    colors: ownFirst(Object.fromEntries(flat(theme.colors ?? {})), own),
    text: lengths(theme.fontSize),
    weights: weights(theme.fontWeight),
    radius: lengths(theme.borderRadius),
    shadows: shadowsOf(theme.boxShadow),
    leading: plainValues(theme.lineHeight),
    tracking: plainValues(theme.letterSpacing),
  };
}

/** What the utilities of an app stand for, or undefined if that cannot be found out. */
export async function readTheme(
  root: string,
): Promise<TailwindTheme | undefined> {
  try {
    const from = createRequire(join(root, "package.json"));
    const own = from.resolve("tailwindcss/package.json");
    const { version } = JSON.parse(await readFile(own, "utf8"));
    if (Number.parseInt(version) < 4) return themeFromConfig(root, from);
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

/**
 * The plugins of an app, with Tailwind looking for classes in the app. It searches the root of the
 * Vite configuration, which is Studio itself here.
 */
export async function searchingIn(
  root: string,
  plugins: readonly PluginOption[],
): Promise<PluginOption[]> {
  const all = await Promise.all(
    plugins.map(async (given) => {
      const plugin = await given;
      if (Array.isArray(plugin)) return searchingIn(root, plugin);
      if (!plugin || !plugin.name.startsWith("@tailwindcss/vite"))
        return plugin;
      const hook = plugin.configResolved;
      const resolved = typeof hook === "function" ? hook : hook?.handler;
      if (!resolved) return plugin;
      const moved: Plugin = {
        ...plugin,
        configResolved(config) {
          const own: ResolvedConfig = new Proxy(config, {
            get: (all, name) =>
              name === "root" ? root : Reflect.get(all, name),
          });
          return resolved.call(this, own);
        },
      };
      return moved;
    }),
  );
  return all;
}
