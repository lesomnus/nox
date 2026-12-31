import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { Project, ProjectComponent } from "../../../tooling/catalog";
import type { ComponentSetup } from "../package/index.mjs";

/** A component of the app with what only the page of Studio needs. */
export type AppComponent = ProjectComponent & {
  label: string;
  group: string;
  /** Its module and its name there, as in `renders`. */
  declared?: string;
  /** Not in the palette, by the configuration or because another entry has it. */
  hidden?: boolean;
  /** Properties that the inspector leaves out. */
  hiddenProps: string[];
  /** Why it cannot be inserted. */
  problem?: string;
  presetLabels: string[];
};
export type AppProject = Omit<Project, "components" | "locals"> & {
  components: AppComponent[];
  locals?: AppComponent[];
  /**
   * The components that each component of the app renders. Both are called by the module and the
   * name in the source, such as `/src/card#Card`.
   */
  renders?: Record<string, string[]>;
};

export const slashes = (path: string) => path.split(sep).join("/");

/** The directories that imports of the app can name without a relative path. */
export function aliasesOf(
  root: string,
  viteAlias: unknown,
  paths: Record<string, string[]> = {},
  pathsBase = root,
): Project["aliases"] {
  const found = new Map<string, string>();
  const add = (name: string, target: string) => {
    const inside = slashes(relative(root, target));
    if (inside.startsWith("..") || found.has(name)) return;
    found.set(name, inside ? `/${inside}/` : "/");
  };
  for (const [name, [target]] of Object.entries(paths))
    if (/^[^*]+\*$/.test(name) && /\/?\*$/.test(target ?? ""))
      add(name.slice(0, -1), resolve(pathsBase, target.slice(0, -1)));
  const manifest = join(root, "package.json");
  if (existsSync(manifest)) {
    const { imports = {} } = JSON.parse(readFileSync(manifest, "utf8"));
    for (const [name, to] of Object.entries(imports)) {
      const target =
        typeof to === "string" ? to : (to as Record<string, unknown>)?.default;
      if (/\/\*$/.test(name) && typeof target === "string")
        if (/\/\*$/.test(target))
          add(name.slice(0, -1), resolve(root, target.slice(0, -1)));
    }
  }
  const list = Array.isArray(viteAlias)
    ? viteAlias.map((a) => [a.find, a.replacement])
    : Object.entries(viteAlias ?? {});
  for (const [name, target] of list)
    if (typeof name === "string" && typeof target === "string")
      if (target.startsWith("/") || /^[a-z]:/i.test(target))
        add(name.replace(/\/?$/, "/"), target);
  return [...found].sort(([a], [b]) => b.length - a.length);
}

export type Request = {
  root: string;
  /** The screens, as paths from the root. */
  screens: readonly string[];
  configured?: Readonly<Record<string, ComponentSetup>>;
  viteAlias?: unknown;
};
/** What a screen takes, as its types say. */
export type ScreenProp = {
  name: string;
  type: string;
  optional: boolean;
  /** A function, which JSON does not have. */
  handler?: true;
  /** A value that the type takes, to begin with. */
  sample?: unknown;
};
export type Found = {
  project: AppProject;
  screenProps: Record<string, ScreenProp[]>;
  notices: string[];
};

const hashOf = (text: string | Buffer) =>
  createHash("sha256").update(text).digest("hex");
const contentHash = async (file: string) =>
  readFile(file).then(hashOf, () => "none");
// A change in how types are read makes older answers useless.
const own = [import.meta.filename, join(import.meta.dirname ?? "", "scan.ts")];

/** What was found, with the files that it depends on. */
export type Scanned = {
  found: Found;
  files: string[];
  /** The revision of each file of the app when its types were read, by path from the root. */
  read: Record<string, string>;
};
type Kept = Scanned & {
  request: string;
  screens: readonly string[];
  hashes: string;
};

/** What every answer depends on. */
const settingsOf = (root: string) =>
  ["package.json", "node_modules/.package-lock.json"].map((f) => join(root, f));
const hashesOf = async (root: string, files: readonly string[]) => {
  const all = [...own, ...settingsOf(root), ...files];
  return hashOf((await Promise.all(all.map((f) => contentHash(f!)))).join());
};
const requestHash = ({ screens: _, ...others }: Request) =>
  hashOf(JSON.stringify(others));
const cachePath = (directory: string) => join(directory, "components.json");

/**
 * The answer of an earlier start. It is not `fresh` if a file changed since, and then does until
 * the types are read again.
 */
export async function readFound(
  directory: string,
  request: Request,
): Promise<(Scanned & { fresh: boolean }) | undefined> {
  try {
    const kept: Kept = JSON.parse(await readFile(cachePath(directory), "utf8"));
    const { found, files, read } = kept;
    if (kept.request !== requestHash(request)) return;
    // Another screen that was open once does no harm.
    const known = request.screens.every((s) => kept.screens.includes(s));
    const now = await hashesOf(request.root, files);
    return { found, files, read, fresh: known && now === kept.hashes };
  } catch {
    // There is none yet, or it is from another version.
  }
}
export async function keepFound(
  directory: string,
  request: Request,
  { found, files, read }: Scanned,
) {
  const kept: Kept = {
    request: requestHash(request),
    screens: request.screens,
    hashes: await hashesOf(request.root, files),
    files,
    found,
    read,
  };
  await mkdir(directory, { recursive: true });
  const path = cachePath(directory);
  await writeFile(path + ".new", JSON.stringify(kept));
  await rename(path + ".new", path);
}
