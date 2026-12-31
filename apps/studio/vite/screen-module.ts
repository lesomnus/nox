import { readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import {
  isCSSRequest,
  normalizePath,
  type EnvironmentModuleNode,
  type ViteDevServer,
} from "vite";
import type { StyleNow } from "../src/client/fresh";
import { sumOf } from "../src/client/sum";
import { SAVED_QUERY, SCREEN_MODULE } from "../src/frame/protocol";
import { isModule, isSheet } from "../src/source/sheet-names";
import { compile } from "./compile";
import { leavesTraces } from "./traces";

const END = ".js";
/** The module that loads a screen, by the path of the screen in the workspace. */
export const loaderOf = (path: string) => SCREEN_MODULE + path + END;

/**
 * Ends the module ID of a screen. Windows can show different screens, and one can import another, so
 * the form with the marks of the editor is a module of its own.
 */
export const MARKED = "?nox-screen";
/** Ends the ID of a file that Studio runs for a component which it does not export. */
const OWN = "?nox-own=";
export const ownModule = (id: string, name: string) => id + OWN + name;
/** The code of such a module. */
export async function ownCode(id: string) {
  const [file, name] = id.split(OWN);
  if (!name || !/^[A-Za-z_$][\w$]*$/.test(name)) return;
  return `${await readFile(file, "utf8")}\nexport { ${name} as __noxOwn };\n`;
}

/** Then comes the revision of the saved file, for the one page that shows it below a draft. */
export const SAVED = `${MARKED}&${SAVED_QUERY}=`;

/** The address under which Vite serves a file. */
export function urlOf(root: string, id: string) {
  const base = normalizePath(root).replace(/\/$/, "") + "/";
  const url = id.startsWith(base)
    ? id.slice(base.length - 1)
    : posix.join("/@fs/", id);
  return encodeURI(url).replace(/[?#]/g, encodeURIComponent);
}

/**
 * The code of such a module. The frame stays the same document when another screen is opened, and
 * a browser runs a module only once for each address, so every opening needs an address of its own.
 * Vite finds out from the text of this module who has to hear of changes: it looks for the path in
 * `accept` and in an import, which never runs. A screen that exports more than components accepts
 * its changes and then passes them on. Vite reloads every page unless this module takes them by
 * itself. The frame has shown them by then.
 */
export function loaderCode(root: string, path: string, id: string) {
  const file = JSON.stringify(id + MARKED);
  const url = JSON.stringify(urlOf(root, id));
  return `export const load = (time, saved) =>
  import(/* @vite-ignore */ ${url} + (saved ? ${JSON.stringify(SAVED)} + saved : ${JSON.stringify(MARKED)}) + "&t=" + time);
import.meta.hot?.accept(${file}, (next) => globalThis.__noxReplaced?.(${JSON.stringify(path)}, next));
import.meta.hot?.accept();
if (0) import(${file});
`;
}
/** The path of the screen that a module loads. */
export const loadedBy = (id: string) =>
  id.startsWith(SCREEN_MODULE) && id.endsWith(END)
    ? id.slice(SCREEN_MODULE.length, -END.length)
    : undefined;

type Modules = Iterable<EnvironmentModuleNode>;
/** A style sheet can name the files that it was made from, which it does not run. */
const importsOf = (module: EnvironmentModuleNode) =>
  module.id && isCSSRequest(module.id) ? [] : [...module.importedModules];

/** Whether an import is a statement, and not a call that can come at any time. Vite does not type it. */
const isStatic = (module: EnvironmentModuleNode, next: EnvironmentModuleNode) =>
  (
    module as { staticImportedUrls?: ReadonlySet<string> }
  ).staticImportedUrls?.has(next.url) ?? true;

/** Modules with everything they import, in the order in which a page that loads anew runs them. */
function runOrder(starts: Modules) {
  const seen = new Set<EnvironmentModuleNode>();
  const order: EnvironmentModuleNode[] = [];
  // What is imported while the page runs comes after the rest.
  const later = [...starts];
  const visit = (module: EnvironmentModuleNode) => {
    if (seen.has(module)) return;
    seen.add(module);
    for (const next of importsOf(module))
      if (isStatic(module, next)) visit(next);
      else later.push(next);
    order.push(module);
  };
  for (const module of later) visit(module);
  return order;
}
const modulesOf = (
  { environments }: ViteDevServer,
  ids: readonly (string | undefined)[],
) =>
  ids.flatMap(
    (id) => (id && environments.client.moduleGraph.getModuleById(id)) || [],
  );

/**
 * The style sheets that modules need, with those of everything they import, in the order that a
 * new page has them in. A frame that showed another screen before still has the ones of that
 * screen, and those that both need are where that screen put them.
 */
export const stylesOf = (
  vite: ViteDevServer,
  ids: readonly (string | undefined)[],
) => sheetsOf(vite, ids).map(({ id }) => id!);
const sheetsOf = (vite: ViteDevServer, ids: readonly (string | undefined)[]) =>
  runOrder(modulesOf(vite, ids)).filter(({ id }) => id && isCSSRequest(id));

/**
 * What Vite serves for these style sheets now. It makes those anew that changed, as it would for a
 * browser that asks, so the answer is about everything that was sent before.
 */
export async function versionsOfStyles(
  vite: ViteDevServer,
  ids: readonly (string | undefined)[],
): Promise<StyleNow[]> {
  const { client } = vite.environments;
  const found = await Promise.all(
    sheetsOf(vite, ids).map(async ({ id, url }) => {
      const result = await client.transformRequest(url).catch(() => null);
      // Vite puts the CSS on a line of its own in the module that adds it to the page.
      const [, css] =
        /^const __vite__css = (".*")$/m.exec(result?.code ?? "") ?? [];
      return css ? [{ id: id!, url, sum: sumOf(JSON.parse(css)) }] : [];
    }),
  );
  return found.flat();
}

/**
 * The files of plain CSS that a screen and its setup need, in the order in which they count. What
 * a style sheet imports is a part of it and comes first. Those of packages are not the app's.
 */
export function plainSheets(
  vite: ViteDevServer,
  root: string,
  ids: readonly (string | undefined)[],
): string[] {
  const base = normalizePath(root).replace(/\/$/, "") + "/";
  const files = runOrder(modulesOf(vite, ids)).flatMap(
    ({ id, file, importedModules }) =>
      // One that is imported as a text or an address applies to nothing.
      id && file && isCSSRequest(id) && !/[?&](inline|raw|url)\b/.test(id)
        ? [...[...importedModules].map((m) => m.file), file]
        : [],
  );
  return [...new Set(files)].flatMap((file) =>
    file?.startsWith(base) &&
    !file.includes("/node_modules/") &&
    isSheet(file) &&
    !isModule(file)
      ? [file.slice(base.length)]
      : [],
  );
}

/** Every file of a screen, with those that its style sheets import. */
export function filesOf(vite: ViteDevServer, id: string) {
  const files = new Set<string>();
  const add = ({ id, file, importedModules }: EnvironmentModuleNode) => {
    if (!file || files.has(file)) return;
    files.add(file);
    if (!id || !isCSSRequest(id)) return;
    // Tailwind names every file that it read, which are no part of the screen.
    for (const next of importedModules)
      if (next.file && isCSSRequest(next.file)) add(next);
  };
  runOrder(modulesOf(vite, [id])).forEach(add);
  return files;
}

/** What is known about the text of a module. */
const known = new Map<string, { stamp: string; traces: boolean }>();

/** Whether the package of a file says that its modules do nothing but export. */
function isPure(file: string) {
  for (let at = dirname(file); at !== dirname(at); at = dirname(at)) {
    if (!/[\\/]node_modules[\\/]/.test(at)) return false;
    let text: string;
    try {
      text = readFileSync(join(at, "package.json"), "utf8");
    } catch {
      continue;
    }
    const { name, sideEffects } = JSON.parse(text);
    // Only a part of the package, which says how to read its files.
    if (!name) continue;
    return (
      sideEffects === false ||
      (Array.isArray(sideEffects) &&
        sideEffects.every((s) => /\.(css|less|s[ac]ss)$/.test(String(s))))
    );
  }
  return false;
}

/**
 * Whether a frame that ran a screen may have something left of it that a new page would not have.
 * What the frame runs itself is the same for every screen.
 */
export async function hasTraces(
  vite: ViteDevServer,
  screen: string,
  /** What every frame runs, and what it runs besides for the app. */
  [frame, setup]: readonly [string, string],
  load: (id: string) => string | undefined,
) {
  const { depsOptimizer } = vite.environments.client;
  const starts = modulesOf(vite, [screen, setup]);
  if (!starts.some(({ id }) => id === screen)) return true;
  const shared = new Set<EnvironmentModuleNode>();
  const queue = modulesOf(vite, [frame]);
  for (const module of queue) {
    if (shared.has(module)) continue;
    shared.add(module);
    queue.push(...importsOf(module).filter((m) => isStatic(module, m)));
  }
  const traces = async ({ id, file, url }: EnvironmentModuleNode) => {
    // Vite's own, and those that only have data.
    if (!id || url.startsWith("/@vite/") || url === "/@react-refresh")
      return false;
    if (isCSSRequest(id) || !/\.[cm]?[jt]sx?(\?|$)/.test(id))
      return id.startsWith("\0") || !/\.\w+(\?|$)/.test(id);
    if (/[?&](url|raw)\b/.test(id)) return false;
    if (!file) return true;
    // Such as the JSX runtime of the screens.
    if (file.startsWith(dirname(frame) + "/")) return false;
    const own = load(id);
    const source = Object.values(depsOptimizer?.metadata.optimized ?? {}).find(
      (d) => normalizePath(d.file) === file,
    )?.src;
    // Every frame runs React, and only the screens need the part of it for development.
    if (source && /\/node_modules\/react(-dom)?\//.test(source)) return false;
    if (own === undefined && isPure(source ?? file)) return false;
    try {
      const { mtimeMs, size } = await stat(file);
      const stamp = own ?? `${mtimeMs} ${size}`;
      const before = known.get(id);
      if (before?.stamp === stamp) return before.traces;
      const text = own ?? (await readFile(file, "utf8"));
      const { code } = await compile(text, file);
      const now = { stamp, traces: leavesTraces(code) };
      known.set(id, now);
      return now.traces;
    } catch {
      return true;
    }
  };
  for (const module of runOrder(starts))
    if (!shared.has(module) && (await traces(module))) return true;
  return false;
}
