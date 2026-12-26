import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import type { Format } from "../src/source/style";
import { slashes } from "./components";

/** The settings of the formatter for most files, and those for the files with others. */
export type Formats = { default: Format; files?: Record<string, Format> };

/** The files that hold such settings. */
export const isFormatFile = (file: string) =>
  /(^|\/)(\.editorconfig|\.prettierrc(\.\w+)?|prettier\.config\.[cm]?[jt]s|package\.json)$/.test(
    file,
  );
/** Where they usually are, also if they do not exist yet. */
export const formatFiles = (root: string) =>
  [".editorconfig", ".prettierrc", ".prettierrc.json"].map((name) =>
    join(root, name),
  );

const flags = [
  "useTabs",
  "semi",
  "singleQuote",
  "jsxSingleQuote",
  "bracketSpacing",
  "bracketSameLine",
  "singleAttributePerLine",
] as const;
const usual: Format = {
  useTabs: false,
  tabWidth: 2,
  semi: true,
  singleQuote: false,
  jsxSingleQuote: false,
};
/** What Studio follows, without values that Prettier would refuse. */
function known(config: Record<string, unknown>): Format {
  const format: Format = {};
  const { printWidth, tabWidth, trailingComma } = config;
  // `off` in an .editorconfig stands for no limit.
  if (printWidth === Infinity) format.printWidth = 1000;
  if (Number.isInteger(printWidth) && (printWidth as number) >= 20)
    format.printWidth = Math.min(printWidth as number, 1000);
  if (Number.isInteger(tabWidth) && (tabWidth as number) > 0)
    format.tabWidth = Math.min(tabWidth as number, 16);
  for (const name of flags)
    if (typeof config[name] === "boolean") format[name] = config[name];
  if (["all", "es5", "none"].includes(trailingComma as string))
    format.trailingComma = trailingComma as Format["trailingComma"];
  return format;
}

type Prettier = {
  resolveConfig(
    file: string,
    options: { editorconfig: boolean },
  ): Promise<Record<string, unknown> | null>;
  clearConfigCache(): Promise<void>;
  format(source: string, options: Record<string, unknown>): Promise<string>;
};
async function prettierOf(root: string): Promise<Prettier | undefined> {
  try {
    const path = createRequire(join(root, "package.json")).resolve("prettier");
    const module = await import(/* @vite-ignore */ pathToFileURL(path).href);
    return module.default ?? module;
  } catch {
    // An app does not need it.
  }
}

/** The settings for some files of an app. The first one stands for those that are not listed. */
export async function readFormats(
  root: string,
  files: readonly string[],
): Promise<Formats> {
  const prettier = await prettierOf(root);
  await prettier?.clearConfigCache();
  const configs = new Map<string, Promise<EditorConfig | undefined>>();
  const formatOf = async (file: string): Promise<Format> => {
    if (!prettier) {
      const own = await plainSettings(file);
      const settings = known(await editorSettings(file, configs));
      return own ? { ...usual, ...settings, ...known(own) } : settings;
    }
    try {
      const config = await prettier.resolveConfig(file, { editorconfig: true });
      // Without any settings, nobody may be using Prettier.
      return config ? { ...usual, ...known(config) } : {};
    } catch {
      // Settings that Prettier refuses.
      return {};
    }
  };
  const [first = {}, ...others] = await Promise.all(files.map(formatOf));
  const same = JSON.stringify(first);
  const special = others.flatMap((format, i): [string, Format][] =>
    JSON.stringify(format) === same
      ? []
      : [[slashes(relative(root, files[i + 1])), format]],
  );
  return {
    default: first,
    ...(special.length && { files: Object.fromEntries(special) }),
  };
}

/**
 * A new file the way Prettier writes it, or as it is where the app does not use that. The file
 * does not have to exist.
 */
export async function formatted(root: string, file: string, source: string) {
  const prettier = await prettierOf(root);
  if (!prettier) return source;
  try {
    await prettier.clearConfigCache();
    const path = join(root, file);
    const config = await prettier.resolveConfig(path, { editorconfig: true });
    return config
      ? await prettier.format(source, { ...config, filepath: path })
      : source;
  } catch {
    // Settings or plugins that do not work.
    return source;
  }
}

/** The settings of Prettier in JSON, where it is not installed. Overrides need Prettier itself. */
async function plainSettings(file: string) {
  for (let directory = dirname(file); ; directory = dirname(directory)) {
    for (const name of [".prettierrc.json", ".prettierrc"])
      try {
        const text = await readFile(join(directory, name), "utf8");
        return JSON.parse(text) as Record<string, unknown>;
      } catch {
        // There is none, or it is not JSON.
      }
    if (dirname(directory) === directory || existsSync(join(directory, ".git")))
      return;
  }
}

type EditorConfig = {
  root: boolean;
  sections: {
    matches: (path: string) => boolean;
    values: Map<string, string>;
  }[];
};

/** A pattern of an .editorconfig, for the path from its directory. */
export function editorGlob(glob: string) {
  let pattern = "";
  let depth = 0;
  const count = (sign: string) => glob.split(sign).length;
  const even = count("{") === count("}");
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i];
    const rest = glob.slice(i);
    const range = /^\{([+-]?\d+)\.\.([+-]?\d+)\}/.exec(rest);
    const set = /^\[(!?)([^\]/]+)\]/.exec(rest);
    if (range) {
      const [low, high] = [Number(range[1]), Number(range[2])].sort(
        (a, b) => a - b,
      );
      // Few files have a number in the name, so any one of the numbers will do.
      const numbers = Array.from(
        { length: Math.min(high - low + 1, 1000) },
        (_, n) => low + n,
      );
      pattern += `(?:${numbers.join("|")})`;
      i += range[0].length - 1;
    } else if (rest.startsWith("**/")) {
      pattern += "(?:.*/)?";
      i += 2;
    } else if (rest.startsWith("**")) {
      pattern += ".*";
      i++;
    } else if (char === "*") pattern += "[^/]*";
    else if (char === "?") pattern += "[^/]";
    else if (set) {
      pattern += `[${set[1] && "^"}${set[2].replace(/[\\^]/g, "\\$&")}]`;
      i += set[0].length - 1;
    } else if (char === "{" && even && /^\{[^{}]*,/.test(rest)) {
      pattern += "(?:";
      depth++;
    } else if (char === "}" && depth) {
      pattern += ")";
      depth--;
    } else if (char === "," && depth) pattern += "|";
    else if (char === "\\" && i + 1 < glob.length)
      pattern += glob[++i].replace(/[^\w]/, "\\$&");
    else pattern += char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  // Without a slash it is about the name in any directory.
  const anywhere = !glob.includes("/");
  const matcher = new RegExp(
    `^${anywhere ? "(?:.*/)?" : ""}${pattern.replace(/^\//, "")}$`,
  );
  return (path: string) => matcher.test(path);
}
function parseEditorConfig(text: string): EditorConfig {
  const config: EditorConfig = { root: false, sections: [] };
  for (const line of text.split(/\r?\n/)) {
    const [, glob] = /^\s*\[(.+)\]\s*$/.exec(line) ?? [];
    if (glob) {
      config.sections.push({ matches: editorGlob(glob), values: new Map() });
      continue;
    }
    const [, name, value] =
      /^\s*([^#;=\s][^=]*?)\s*=\s*(.*?)\s*$/.exec(line) ?? [];
    if (!name) continue;
    const section = config.sections.at(-1);
    if (section) section.values.set(name.toLowerCase(), value.toLowerCase());
    else if (name.toLowerCase() === "root")
      config.root = value.toLowerCase() === "true";
  }
  return config;
}
/** What an .editorconfig says about a file, under the names of Prettier. */
async function editorSettings(
  file: string,
  known: Map<string, Promise<EditorConfig | undefined>>,
) {
  const values = new Map<string, string>();
  const all: { directory: string; config: EditorConfig }[] = [];
  for (let directory = dirname(file); ; directory = dirname(directory)) {
    const path = join(directory, ".editorconfig");
    if (!known.has(path))
      known.set(
        path,
        readFile(path, "utf8").then(parseEditorConfig, () => undefined),
      );
    const config = await known.get(path);
    if (config) all.unshift({ directory, config });
    if (config?.root || dirname(directory) === directory) break;
    if (existsSync(join(directory, ".git"))) break;
  }
  for (const { directory, config } of all)
    for (const section of config.sections)
      if (section.matches(slashes(relative(directory, file))))
        for (const [name, value] of section.values) values.set(name, value);
  const settings: Record<string, unknown> = {};
  const style = values.get("indent_style");
  const size = values.get("indent_size");
  const tab = values.get("tab_width");
  const length = values.get("max_line_length");
  if (style === "tab" || style === "space") settings.useTabs = style === "tab";
  const width = Number(size && size !== "tab" && size !== "unset" ? size : tab);
  if (width) settings.tabWidth = width;
  if (length)
    settings.printWidth = length === "off" ? Infinity : Number(length);
  return settings;
}
