import { existsSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  loadConfigFromFile,
  mergeConfig,
  searchForWorkspaceRoot,
  type InlineConfig,
  type PluginOption,
  type UserConfig,
} from "vite";
import { componentNames } from "../../../tooling/catalog";
import type { StudioConfig } from "../package/index.mjs";
import type { ExecutionPolicy } from "../src/client/protocol";
import { base, packageRoot, studioRoot } from "./config";
import { noxStudio } from "./index";
import { findScreens } from "./screens";

export type ProjectOptions = {
  /** Where the command runs. */
  directory: string;
  config?: string;
  screen?: string;
  port?: number;
};

const EXTENSIONS = ["ts", "mts", "js", "mjs"];
const env = { command: "serve", mode: "development" } as const;

function found(directory: string, name: string) {
  return EXTENSIONS.map((e) => join(directory, `${name}.${e}`)).find(
    existsSync,
  );
}

async function load<T>(file: string) {
  if (!existsSync(file)) throw new Error(`${file} does not exist.`);
  const loaded = await loadConfigFromFile(env, file, dirname(file));
  if (!loaded) throw new Error(`${file} could not be read.`);
  return loaded.config as T;
}

/** The parts of the app's configuration that its modules need to run. */
function partsOf(app: UserConfig, directory: string): UserConfig {
  const { plugins, resolve: names, css, define, json, assetsInclude } = app;
  const from = resolve(directory, app.root ?? "");
  const { envPrefix, publicDir, optimizeDeps, server } = app;
  const parts = {
    plugins,
    resolve: names,
    css,
    define,
    json,
    assetsInclude,
    envPrefix,
    envDir:
      app.envDir === false ? (false as const) : resolve(from, app.envDir ?? ""),
    publicDir:
      publicDir === false
        ? (false as const)
        : resolve(from, publicDir ?? "public"),
    optimizeDeps,
    server: server?.proxy && { proxy: server.proxy },
  };
  return Object.fromEntries(
    Object.entries(parts).filter(([, value]) => value !== undefined),
  );
}

async function names(plugins: PluginOption[] | undefined): Promise<string[]> {
  const all = await Promise.all(
    (plugins ?? []).map(async (plugin) => {
      const now = await plugin;
      if (!now) return [];
      return Array.isArray(now) ? names(now) : [now.name];
    }),
  );
  return all.flat();
}

/** The React plugin of the app, unless its configuration has one already. */
async function react(root: string, app: UserConfig) {
  if ((await names(app.plugins)).some((name) => /^vite:react/.test(name)))
    return [];
  const from = createRequire(join(root, "package.json"));
  try {
    const path = from.resolve("@vitejs/plugin-react");
    return [
      (await import(/* @vite-ignore */ pathToFileURL(path).href)).default(),
    ];
  } catch {
    throw new Error(
      "Nox Studio needs a React plugin. Install @vitejs/plugin-react, or name the Vite configuration that has one as `vite` in nox-studio.config.ts.",
    );
  }
}

/**
 * Studio offers what the catalog lists, and is built from it. An app with another version of Nox
 * would get a page that does not load, or a screen that breaks with the first insert.
 */
async function checkNox(root: string) {
  const from = createRequire(join(root, "package.json"));
  const entry = from.resolve
    .paths("@lesomnus/nox")
    ?.map((directory) => join(directory, "@lesomnus/nox/dist/index.js"))
    .find(existsSync);
  if (!entry)
    throw new Error(
      `${root} has no built @lesomnus/nox. Install the version that Studio was made with.`,
    );
  const code = await readFile(entry, "utf8");
  const names = new Set(
    [...code.matchAll(/\bexport\s*\{([^}]*)\}/g)].flatMap(([, list]) =>
      list.split(",").map((name) =>
        name
          .trim()
          .split(/\s+as\s+/)
          .pop(),
      ),
    ),
  );
  const missing = componentNames.filter((name) => !names.has(name));
  if (missing.length)
    throw new Error(
      `This Studio needs a newer @lesomnus/nox than ${dirname(dirname(entry))}, which lacks ${missing.join(", ")}. Install the version that Studio was made with.`,
    );
}

/** What a project says about itself, and where it is. */
async function readProject(from: string, named?: string) {
  const file = named ? resolve(from, named) : found(from, "nox-studio.config");
  const config = file ? await load<StudioConfig>(file) : {};
  const directory = file ? dirname(file) : from;
  const root = realpathSync(resolve(directory, config.root ?? ""));
  const stateDir =
    process.env.NOX_STUDIO_STATE_DIR ||
    (config.stateDir && resolve(directory, config.stateDir)) ||
    undefined;
  return { config, directory, root, stateDir };
}
/** Where an agent finds the edit server of a project. `agent/mcp.mjs` asks. */
export async function projectPlace(from: string) {
  const { root, stateDir } = await readProject(from);
  return { root, stateDir };
}

/** The Vite configuration that opens Studio on the project of somebody else. */
export async function projectConfig(
  options: ProjectOptions,
): Promise<InlineConfig> {
  const { config, directory, root, stateDir } = await readProject(
    options.directory,
    options.config,
  );
  const inside = (path: string) => {
    const from = relative(root, path);
    if (from.startsWith("..") || isAbsolute(from))
      throw new Error(`${path} is outside of ${root}.`);
    return path;
  };

  await checkNox(root);
  const patterns = [config.screens ?? "**/*.tsx"].flat();
  const first =
    (options.screen && resolve(options.directory, options.screen)) ??
    (config.screen && resolve(directory, config.screen)) ??
    findScreens(root, patterns)
      .map((path) => join(root, path))
      .at(0);
  if (!first)
    throw new Error(`No TSX file in ${root} matches ${patterns.join(", ")}.`);
  if (!existsSync(first)) throw new Error(`${first} does not exist.`);
  const screen = inside(realpathSync(first));

  let app: UserConfig = {};
  let appDirectory = directory;
  if (typeof config.vite === "object") app = config.vite;
  else if (config.vite !== false) {
    const path = config.vite
      ? resolve(directory, config.vite)
      : found(directory, "vite.config");
    if (path) {
      app = await load<UserConfig>(path);
      appDirectory = dirname(path);
    }
  }
  const setup = config.setup && resolve(directory, config.setup);
  if (setup && !existsSync(setup)) throw new Error(`${setup} does not exist.`);
  const port = options.port ?? config.port;
  if (port !== undefined && !(Number.isInteger(port) && port >= 0))
    throw new Error("The port has to be a number.");

  return mergeConfig<InlineConfig, InlineConfig>(
    mergeConfig<InlineConfig, InlineConfig>(partsOf(app, appDirectory), base),
    {
      configFile: false,
      // Away from the cache of the app, whose own server may be running.
      cacheDir: join(root, "node_modules/.vite-nox-studio"),
      server: {
        ...(port !== undefined && { port }),
        fs: {
          allow: [packageRoot, root, searchForWorkspaceRoot(root)],
        },
      },
      optimizeDeps: {
        // Found now, or else the page starts over when a screen imports something new.
        entries: [
          join(studioRoot, "index.html"),
          join(studioRoot, "src/frame/frame.html"),
          screen,
          ...findScreens(root, patterns).map((path) => join(root, path)),
          ...(setup ? [setup] : []),
        ],
      },
      plugins: [
        await react(root, app),
        noxStudio({
          workspace: root,
          screen,
          screens: patterns,
          setup,
          stateDir,
          executionPolicy: (process.env.NOX_STUDIO_EXECUTION_POLICY ||
            undefined) as ExecutionPolicy | undefined,
        }),
      ],
    },
  );
}
