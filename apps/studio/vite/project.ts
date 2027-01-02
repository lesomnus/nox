import { existsSync, globSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import {
  loadConfigFromFile,
  mergeConfig,
  searchForWorkspaceRoot,
  type InlineConfig,
  type PluginOption,
  type UserConfig,
} from "vite";
import type { StudioConfig } from "../package/index.mjs";
import type { ExecutionPolicy } from "../src/client/protocol";
import { checkNox } from "./app";
import { searchingIn } from "./app-plugins";
import { AppSetup } from "./app-setup";
import { base, packageRoot, studioRoot } from "./config";
import { noxStudio } from "./index";
import { devicesOf, isolationHeaders, isolationOf } from "./isolation";
import { LiveApp } from "./live-app";
import { linkedPackages } from "./reading";
import { findConfig, readConfig, ScreenNetwork } from "./screen-network";
import { findScreens } from "./screens";
import { wantsTailwind } from "./tailwind-setting";

export type ProjectOptions = {
  /** Where the command runs. */
  directory: string;
  config?: string;
  screen?: string;
  port?: number;
};

const STATE_DIR = ".nox-studio";
// Every name that Vite itself looks for. Of two files the same one counts as before `cjs` and `cts`.
const EXTENSIONS = ["ts", "mts", "js", "mjs", "cjs", "cts"];
const env = { command: "serve", mode: "development" } as const;

/** The Vite configuration of the app in a directory, if it has one. */
export function findViteConfig(directory: string) {
  return EXTENSIONS.map((e) => join(directory, `vite.config.${e}`)).find(
    existsSync,
  );
}

/**
 * The Vite configuration that the app runs with, and the directory it speaks of. Somebody who has
 * one elsewhere sees only that an alias is not found, so a missing file is told.
 */
export async function viteOf(given: StudioConfig["vite"], directory: string) {
  if (typeof given === "object") return { app: given, directory };
  if (given === false) return { app: {}, directory };
  const path = given ? resolve(directory, given) : findViteConfig(directory);
  if (path)
    return { app: await load<UserConfig>(path), directory: dirname(path) };
  return {
    app: {},
    directory,
    notice: `There is no vite.config.* in ${directory}, so the app runs without plugins and aliases of its own. Name the file as \`vite\` in nox-studio.config.ts, or write \`vite: false\` if the app has none.`,
  };
}

async function load<T>(file: string) {
  if (!existsSync(file)) throw new Error(`${file} does not exist.`);
  const loaded = await loadConfigFromFile(env, file, dirname(file));
  if (!loaded) throw new Error(`${file} could not be read.`);
  return loaded.config as T;
}

/** The parts of the app's configuration that its modules need to run. */
async function partsOf(
  app: UserConfig,
  directory: string,
): Promise<UserConfig> {
  const { plugins, resolve: names, css, define, json, assetsInclude } = app;
  const from = resolve(directory, app.root ?? "");
  const { envPrefix, publicDir, optimizeDeps, server, worker } = app;
  const parts = {
    plugins: plugins && (await searchingIn(from, plugins)),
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
    worker,
    server: server && {
      ...(server.proxy && { proxy: server.proxy }),
      headers: isolationHeaders(server.headers),
    },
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

/** What the page of Studio itself takes from Nox. */
async function uiNames() {
  const files = globSync("src/**/*.tsx", { cwd: studioRoot });
  const names = await Promise.all(
    files.map(async (file) => {
      const code = await readFile(join(studioRoot, file), "utf8");
      const imports = code.matchAll(
        /^import \{([^}]*)\} from "@lesomnus\/nox";/gm,
      );
      return [...imports].flatMap(([, list]) =>
        list
          .split(",")
          .map((name) => name.trim().split(/\s+as\s+/)[0])
          .filter((name) => name && !name.startsWith("type ")),
      );
    }),
  );
  return new Set(names.flat());
}

/** The files and directories that the app has short names for. */
function aliased({ resolve: names }: UserConfig) {
  const all: unknown[] = Array.isArray(names?.alias)
    ? names.alias.map((a: { replacement: string }) => a.replacement)
    : Object.values(names?.alias ?? {});
  return all.filter(
    (path): path is string =>
      typeof path === "string" && isAbsolute(path) && existsSync(path),
  );
}

/** What a project says about itself, and where it is. */
async function readProject(from: string, named?: string) {
  const file = named ? resolve(from, named) : findConfig(from);
  const config = file ? await readConfig(file) : {};
  const directory = file ? dirname(file) : from;
  const root = realpathSync(resolve(directory, config.root ?? ""));
  const stateDir =
    process.env.NOX_STUDIO_STATE_DIR ||
    (config.stateDir && resolve(directory, config.stateDir)) ||
    undefined;
  return { config, file, directory, root, stateDir };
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
  const { config, file, directory, root, stateDir } = await readProject(
    options.directory,
    options.config,
  );
  const inside = (path: string) => {
    const from = relative(root, path);
    if (from.startsWith("..") || isAbsolute(from))
      throw new Error(`${path} is outside of ${root}.`);
    return path;
  };

  const nox = await checkNox(root, await uiNames());
  const patterns = [config.screens ?? "**/*.tsx"].flat();
  // Whoever typed a wrong name sees it in the same terminal.
  const typed = options.screen && resolve(options.directory, options.screen);
  if (typed && !existsSync(typed)) throw new Error(`${typed} does not exist.`);
  const first = typed ?? (config.screen && resolve(directory, config.screen));
  // The one of the configuration can be on another branch. The page tells about it. Without
  // either, the edit server finds the first file with a component.
  const screen =
    first && inside(existsSync(first) ? realpathSync(first) : first);
  const own = screen ? [relative(root, screen).split(sep).join("/")] : [];

  const vite = await viteOf(config.vite, directory);
  const app: UserConfig = vite.app;
  const appDirectory = vite.directory;
  if (vite.notice) nox.notices.push(vite.notice);
  const named = config.setup && resolve(directory, config.setup);
  // It can be on another branch as well. The page tells about it.
  const setup = named && existsSync(named) ? named : undefined;
  // Away from the cache of the app, whose own server may be running.
  const cacheDir = join(root, "node_modules/.vite-nox-studio");
  const screens = () => [...new Set([...own, ...findScreens(root, patterns)])];
  const about = await LiveApp.open({
    screen,
    screens,
    request: {
      root,
      screens: screens(),
      configured: config.components,
      viteAlias: app.resolve?.alias,
    },
    directory: stateDir ?? join(root, STATE_DIR),
    nox,
    asksForNox: true,
    tailwind: wantsTailwind(config.tailwind),
  });
  for (const notice of about.info.notices) console.warn(notice);
  const network = new ScreenNetwork(directory, file, config);
  // A wrong value ends the start, and not the first page.
  isolationOf(config.crossOriginIsolation);
  const port = options.port ?? config.port;
  if (port !== undefined && !(Number.isInteger(port) && port >= 0))
    throw new Error("The port has to be a number.");

  return mergeConfig<InlineConfig, InlineConfig>(
    mergeConfig<InlineConfig, InlineConfig>(
      await partsOf(app, appDirectory),
      base,
    ),
    {
      configFile: false,
      cacheDir,
      server: {
        ...(port !== undefined && { port }),
        fs: {
          // Not the whole workspace, which has the sources and the notes of other projects.
          allow: [
            packageRoot,
            root,
            directory,
            appDirectory,
            join(searchForWorkspaceRoot(root), "node_modules"),
            ...linkedPackages(root),
            ...aliased(app),
            ...(app.server?.fs?.allow ?? []).map((path) =>
              resolve(appDirectory, app.root ?? "", path),
            ),
          ],
        },
      },
      optimizeDeps: {
        // Found now, or else the page starts over when a screen imports something new.
        entries: [
          join(studioRoot, "index.html"),
          join(studioRoot, "src/frame/frame.html"),
          ...screens().map((path) => join(root, path)),
          ...(setup ? [setup] : []),
        ],
      },
      plugins: [
        await react(root, app),
        noxStudio({
          workspace: root,
          screen,
          screens: patterns,
          setup: new AppSetup(
            { root, directory, app: resolve(appDirectory, app.root ?? "") },
            network,
            setup,
          ),
          stateDir,
          app: about,
          network,
          isolation: config.crossOriginIsolation,
          devices: devicesOf(config.devices, app.server?.headers),
          executionPolicy: (process.env.NOX_STUDIO_EXECUTION_POLICY ||
            undefined) as ExecutionPolicy | undefined,
        }),
      ],
    },
  );
}
