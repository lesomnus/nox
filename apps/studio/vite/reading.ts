import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";
import type { ServerResponse } from "node:http";
import { normalizePath, type ResolvedConfig } from "vite";

/**
 * What nobody gets, wherever it is. The first ones are Vite's defaults, which a list replaces. The
 * state directory has the address and the token of the edit server for AI agents.
 */
export const DENIED = [
  ".env",
  ".env.*",
  "*.{crt,pem}",
  "**/.git/**",
  "**/.nox-studio/**",
  // Tools keep what they like there. The one of Studio has the Nox that the screens import.
  "**/node_modules/.cache/!(nox-studio)",
  "**/node_modules/.cache/!(nox-studio)/**",
];

const real = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};
const isIn = (directory: string, file: string) => {
  const from = relative(directory, file);
  return !/^\.\.([\\/]|$)/.test(from) && !isAbsolute(from);
};
/** The file that a module or an address below `/@fs/` stands for. */
const fileOf = (id: string) => id.replace(/[?#].*$/s, "");

/** Vite does not document the last two. */
type Reading = Pick<ResolvedConfig, "server"> & {
  fsDenyGlob?: (path: string) => boolean;
  safeModulePaths?: ReadonlySet<string>;
};
/**
 * Whether a screen may have a file. Vite serves everything that a module imports, wherever it is, so
 * code that imports a file as text could read all that the person can. Here only the directories
 * count, and the packages that an import finds.
 */
export function mayRead(
  { server: { fs }, fsDenyGlob }: Reading,
  file: string,
  /** A module imports it. */
  imported: boolean,
) {
  const place = real(file);
  const paths = [normalizePath(file), normalizePath(place)];
  if (paths.some((path) => fsDenyGlob?.(path))) return false;
  // Some package managers keep all packages in one place of the machine.
  if (imported && normalizePath(place).includes("/node_modules/")) return true;
  return fs.allow.some((directory) => isIn(real(directory), place));
}

/** Refuses a module that is a file outside of the project. */
export function expectReadable(config: ResolvedConfig, id: string) {
  const file = fileOf(id);
  if (id.includes("\0") || !isAbsolute(file)) return;
  if (!existsSync(file) || mayRead(config, file, true)) return;
  throw new Error(
    `The screen may not load ${file}, which is outside of the project or secret. If it needs the file, name its directory in \`server.fs.allow\` of the Vite configuration.`,
  );
}

/** Answers requests for files that a screen may not have. Returns whether it did. */
export function refuseFile(
  config: ResolvedConfig,
  url: string,
  res: ServerResponse,
) {
  let path: string;
  try {
    path = decodeURIComponent(fileOf(url));
  } catch {
    res.writeHead(400).end();
    return true;
  }
  const at = /^\/+@fs\/+/i.exec(path);
  if (!at) return false;
  const rest = path.slice(at[0].length);
  const file = /^[a-z]:/i.test(rest) ? rest : join("/", rest);
  const { safeModulePaths } = config as Reading;
  const imported = !!safeModulePaths?.has(normalizePath(file));
  if (mayRead(config, file, imported)) return false;
  res.writeHead(403).end();
  return true;
}

type Package = Record<
  "dependencies" | "devDependencies" | "peerDependencies",
  Record<string, string> | undefined
>;
/** The directories of the packages that an app has as links, such as those of its workspace. */
export function linkedPackages(root: string) {
  const found = new Set<string>();
  const visit = (directory: string) => {
    for (const from of above(directory)) {
      const file = join(from, "package.json");
      if (!existsSync(file)) continue;
      let about: Partial<Package>;
      try {
        about = JSON.parse(readFileSync(file, "utf8")) as Partial<Package>;
      } catch {
        return;
      }
      const names = Object.keys({
        ...about.dependencies,
        ...about.devDependencies,
        ...about.peerDependencies,
      });
      for (const name of names) {
        const at = above(from)
          .map((d) => join(d, "node_modules", name))
          .find(existsSync);
        const place = at && real(at);
        if (!place || found.has(place)) continue;
        if (normalizePath(place).includes("/node_modules/")) continue;
        found.add(place);
        visit(place);
      }
      return;
    }
  };
  visit(root);
  return [...found];
}
function above(directory: string) {
  const all = [directory];
  while (dirname(all.at(-1)!) !== all.at(-1)) all.push(dirname(all.at(-1)!));
  return all;
}
