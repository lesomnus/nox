import { posix } from "node:path";
import { isCSSRequest, normalizePath, type ViteDevServer } from "vite";
import { SCREEN_MODULE } from "../src/frame/protocol";

const END = ".js";
/** The module that loads a screen, by the path of the screen in the workspace. */
export const loaderOf = (path: string) => SCREEN_MODULE + path + END;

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
 * `accept` and in an import, which never runs.
 */
export function loaderCode(root: string, path: string, id: string) {
  const file = JSON.stringify(id);
  return `export const load = (time) => import(/* @vite-ignore */ ${JSON.stringify(urlOf(root, id) + "?t=")} + time);
import.meta.hot?.accept(${file}, (next) => globalThis.__noxReplaced?.(${JSON.stringify(path)}, next));
if (0) import(${file});
`;
}
/** The path of the screen that a module loads. */
export const loadedBy = (id: string) =>
  id.startsWith(SCREEN_MODULE) && id.endsWith(END)
    ? id.slice(SCREEN_MODULE.length, -END.length)
    : undefined;

/**
 * The style sheets that a module needs, with those of everything it imports. A frame that showed
 * another screen before still has the ones of that screen.
 */
export function stylesOf(
  { environments }: ViteDevServer,
  ids: readonly (string | undefined)[],
) {
  const { moduleGraph } = environments.client;
  const queue = ids.flatMap(
    (id) => (id && moduleGraph.getModuleById(id)) || [],
  );
  const seen = new Set(queue);
  for (const module of queue)
    for (const next of module.importedModules)
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
  return queue.flatMap(({ id }) => (id && isCSSRequest(id) ? [id] : []));
}
