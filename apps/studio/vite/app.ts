import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { catalogVersion, componentNames } from "../../../tooling/catalog";
import type { CatalogData } from "../../../tooling/catalog/adopt";
import type { AppProject, ScreenProp } from "./components";
import type { TailwindTheme } from "../src/state/tailwind";
import type { FrameNetwork } from "../src/client/network";
import type { ConfigProblem } from "../src/client/config-problem";
import type { Formats } from "./format";

/** What Studio knows about the app besides its files. The page gets all of it. */
export type AppInfo = {
  project: AppProject;
  /** What the Nox of the app offers, if it is not what this Studio was made with. */
  catalog?: CatalogData;
  /** What the screens take, by path. */
  screenProps?: Record<string, ScreenProp[]>;
  /** Whether it has Tailwind. Its classes are then a list. */
  tailwind: boolean;
  /** What its utilities stand for, if Studio writes classes and that is known. */
  utilities?: TailwindTheme;
  /** How the app formats its files. */
  format?: Formats;
  /** What does not fit together, for the person at the screen. */
  notices: string[];
  /** Something to know once. The person can put it away for good. */
  hint?: string;
  /** Where the code of the screens may go. */
  network?: FrameNetwork;
  /** Hosts that the configuration lists, also if the mode does not let them through. */
  listedHosts?: readonly string[];
  /** Nobody has chosen where the screens may go, so the policy is the usual one. */
  usualNetwork?: boolean;
  /** Why the configuration as it is now does not count. The last one that worked does. */
  configProblem?: ConfigProblem;
  /** No file of the app imports Nox. What needs it says so, and Studio adds none of its styles. */
  withoutNox?: boolean;
  /** There is no `tsconfig.json`, so the compiler has nothing but its usual settings. */
  withoutConfig?: boolean;
  /** What the project lets the screens use of the machine. */
  devices?: readonly string[];
  /** The module that surrounds the screens, if there is one. */
  setup?: string;
  /** The types are being read. The components are missing, or those of an earlier start. */
  reading?: boolean;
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

/** The Nox that an app has, if it is built. */
export async function findNox(root: string) {
  const entry = createRequire(join(root, "package.json"))
    .resolve.paths(NOX)
    ?.map((directory) => join(directory, NOX, "dist/index.js"))
    .find(existsSync);
  if (!entry) return;
  const directory = dirname(dirname(entry));
  const { version }: { version?: string } = await json(
    join(directory, "package.json"),
  ).catch(() => ({}));
  return { entry, directory, version };
}

/**
 * Says that the two packages are not from one release. A release gives both one version, and so do
 * archives that nobody gave a version. A checkout is no package of Studio and has no version.
 */
export function versionNotice(
  studio: { name?: string; version?: string },
  nox: string | undefined,
) {
  if (studio.name !== `${NOX}-studio` || !studio.version || !nox) return;
  if (studio.version === nox) return;
  return `Studio ${studio.version} with ${NOX} ${nox}. Take both archives from the same release.`;
}
/** The same for the Studio that runs and the Nox of an app. */
export async function versionsOf(root: string, studio: string) {
  const own = await json(join(studio, "package.json")).catch(() => ({}));
  return versionNotice(own, (await findNox(root))?.version);
}

/**
 * Studio is built from Nox, and its catalog describes one version of it. An app can have another.
 * Then the catalog of the app's Nox counts, or what is missing there is not offered.
 */
export async function checkNox(root: string, uiNames: ReadonlySet<string>) {
  const found = await findNox(root);
  if (!found)
    throw new Error(
      `${root} has no built ${NOX}. Install the version that Studio was made with.`,
    );
  const { entry, directory, version = "?" } = found;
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
  // Code is not held to a catalog that describes another version.
  const lenient = notices.length > 0 && { attributes: [] };
  const missing = componentNames.filter((name) => !names.has(name));
  if (!missing.length)
    return { notices, ...(lenient && { catalog: { ...own, ...lenient } }) };
  notices.push(
    `${NOX} ${version} of this app lacks ${missing.join(", ")}. Studio does not offer ${missing.length === 1 ? "it" : "them"}.`,
  );
  const gone = new Set<string>(missing);
  const uses = (code: string) =>
    missing.some((n) => new RegExp(`<${n}\\b`).test(code));
  const catalog: CatalogData = {
    ...own,
    ...lenient,
    components: own.components.filter((c) => !gone.has(c.name)),
    presets: own.presets
      .filter((p) => !gone.has(p.component ?? p.name) && !uses(p.template))
      // Without what it usually comes with, the component itself is still there.
      .map(({ starter, ...p }) =>
        starter && !uses(starter) ? { ...p, starter } : p,
      ),
  };
  return { notices, catalog };
}

/** Writes what the edit server reads, and returns the path. */
export async function writeCatalog(
  app: AppInfo,
  directory: string,
  /** See `Scanned`. */
  read: Record<string, string> = {},
) {
  const { components, locals, aliases, imports } = app.project;
  const catalog = app.catalog ?? (await json(catalogFile));
  const path = join(directory, "catalog.json");
  await mkdir(directory, { recursive: true });
  // Agents may read it at any time.
  await writeFile(
    path + ".new",
    JSON.stringify({
      ...catalog,
      project: { components, locals, aliases, imports, read },
      format: app.format,
    }),
  );
  await rename(path + ".new", path);
  return path;
}
