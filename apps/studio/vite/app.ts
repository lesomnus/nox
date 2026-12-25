import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { catalogVersion, componentNames } from "../../../tooling/catalog";
import type { ComponentSetup } from "../package/index.mjs";
import type { CatalogData } from "../../../tooling/catalog/adopt";
import { findComponents, type AppProject, type ScreenProp } from "./components";

/** What Studio knows about the app besides its files. The page gets all of it. */
export type AppInfo = {
  project: AppProject;
  /** What the Nox of the app offers, if it is not what this Studio was made with. */
  catalog?: CatalogData;
  /** What the screens take, by path. */
  screenProps?: Record<string, ScreenProp[]>;
  tailwind: boolean;
  /** The columns of a line in the settings of Prettier. */
  printWidth?: number;
  /** What does not fit together, for the person at the screen. */
  notices: string[];
};
export const noApp: AppInfo = {
  project: { components: [], aliases: [] },
  tailwind: false,
  notices: [],
};

const NOX = "@lesomnus/nox";
const json = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const catalogFile = fileURLToPath(
  new URL("../../../tooling/catalog/catalog.json", import.meta.url),
);

/**
 * Studio is built from Nox, and its catalog describes one version of it. An app can have another.
 * Then the catalog of the app's Nox counts, or what is missing there is not offered.
 */
export async function checkNox(root: string, uiNames: ReadonlySet<string>) {
  const from = createRequire(join(root, "package.json"));
  const entry = from.resolve
    .paths(NOX)
    ?.map((directory) => join(directory, NOX, "dist/index.js"))
    .find(existsSync);
  if (!entry)
    throw new Error(
      `${root} has no built ${NOX}. Install the version that Studio was made with.`,
    );
  const directory = dirname(dirname(entry));
  const { version = "?" } = await json(join(directory, "package.json")).catch(
    () => ({}),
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
  const unusable = [...uiNames].filter((name) => !names.has(name));
  if (unusable.length)
    throw new Error(
      `Studio itself is made of components that ${NOX} ${version} in ${directory} does not have: ${unusable.join(", ")}. Install the version that Studio was made with.`,
    );
  const own: CatalogData = await json(catalogFile);
  const shipped = join(directory, "dist/catalog.json");
  const notices: string[] = [];
  if (existsSync(shipped)) {
    const theirs: CatalogData = await json(shipped);
    const major = (v = "") => v.split(".")[0];
    if (major(theirs.version) === major(catalogVersion))
      return {
        notices,
        ...(JSON.stringify(theirs) !== JSON.stringify(own) && {
          catalog: theirs,
        }),
      };
    notices.push(
      `The catalog of ${NOX} ${version} has version ${theirs.version}, and this Studio reads ${catalogVersion}. Studio uses its own, so some properties may not match.`,
    );
  }
  const missing = componentNames.filter((name) => !names.has(name));
  if (!missing.length) return { notices };
  notices.push(
    `${NOX} ${version} of this app lacks ${missing.join(", ")}. Studio does not offer ${missing.length === 1 ? "it" : "them"}.`,
  );
  const gone = new Set<string>(missing);
  const uses = (code: string) => missing.some((n) => code.includes(`<${n}`));
  const catalog: CatalogData = {
    ...own,
    components: own.components.filter((c) => !gone.has(c.name)),
    presets: own.presets.filter(
      (p) => !gone.has(p.component ?? p.name) && !uses(p.template),
    ),
  };
  return { notices, catalog };
}

async function usesTailwind(root: string) {
  const { dependencies, devDependencies } = await json(
    join(root, "package.json"),
  ).catch(() => ({}));
  const names = Object.keys({ ...dependencies, ...devDependencies });
  return (
    names.some((name) => /^(tailwindcss|@tailwindcss\/.+)$/.test(name)) ||
    ["js", "cjs", "mjs", "ts"].some((e) =>
      existsSync(join(root, `tailwind.config.${e}`)),
    )
  );
}

async function printWidthOf(root: string, screen: string) {
  try {
    const path = createRequire(join(root, "package.json")).resolve("prettier");
    const module = await import(/* @vite-ignore */ pathToFileURL(path).href);
    const { resolveConfig } = module.default ?? module;
    const config = await resolveConfig(screen, { editorconfig: true });
    const width = config?.printWidth;
    return Number.isInteger(width) && width >= 20 && width <= 1000
      ? (width as number)
      : undefined;
  } catch {
    // Without Prettier or with a configuration that it refuses, its default counts.
  }
}

/** Looks at the app once, when Studio starts. */
export async function readApp(options: {
  root: string;
  screen: string;
  screens: readonly string[];
  components?: Readonly<Record<string, ComponentSetup>>;
  viteAlias?: unknown;
  /** For answers that take long to find. */
  cache: string;
  nox?: Pick<AppInfo, "catalog" | "notices">;
}): Promise<AppInfo> {
  const { root, screen, screens, components, viteAlias, cache, nox } = options;
  const [found, tailwind, printWidth] = await Promise.all([
    findComponents(
      { root, screens, configured: components, viteAlias },
      cache,
    ).catch((e: Error) => ({
      ...noApp,
      screenProps: {},
      notices: [
        `Studio could not read the types of the app's components: ${e.message}`,
      ],
    })),
    usesTailwind(root),
    printWidthOf(root, screen),
  ]);
  return {
    project: found.project,
    screenProps: found.screenProps,
    catalog: nox?.catalog,
    tailwind,
    printWidth,
    notices: [...(nox?.notices ?? []), ...found.notices],
  };
}

/** Writes what the edit server reads at its start, and returns the path. */
export async function writeCatalog(app: AppInfo, directory: string) {
  const { components, aliases } = app.project;
  if (!components.length && !app.catalog) return;
  const catalog = app.catalog ?? (await json(catalogFile));
  const path = join(directory, "catalog.json");
  await mkdir(directory, { recursive: true });
  await writeFile(
    path,
    JSON.stringify({ ...catalog, project: { components, aliases } }),
  );
  return path;
}
