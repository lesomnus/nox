import { readFile } from "node:fs/promises";
import { relative, sep } from "node:path";
import type { EnvironmentModuleNode, ViteDevServer } from "vite";

export type Importer = {
  /** In the workspace. */
  path: string;
  line: number;
  column: number;
  /** The module as the file names it. */
  from: string;
};

const statement =
  /\b(?:import|export)\s+(?:type\s+)?([\w$]+\s*,\s*)?(\{[^}]*\}|[\w$]+)\s*from\s*(["'])(.+?)\3/g;
/** Where a source imports a name from another module, for each statement that does. */
export function importsOf(source: string, name: string) {
  const found: Omit<Importer, "path">[] = [];
  for (const match of source.matchAll(statement)) {
    const [whole, first = "", names, , from] = match;
    const braces = names.startsWith("{");
    const inside = braces
      ? new RegExp(`(?<=[{,\\s])${escape(name)}(?=[\\s,}])`).exec(names)
      : undefined;
    const isDefault = name === "default" && (!!first || !braces);
    if (!inside && !isDefault) continue;
    const at =
      match.index +
      (inside ? whole.indexOf(names, first.length) + inside.index : 0);
    const lines = source.slice(0, at).split("\n");
    found.push({ line: lines.length, column: lines.at(-1)!.length + 1, from });
  }
  return found;
}
const escape = (text: string) => text.replace(/[$.*+?^()[\]{}|\\]/g, "\\$&");

/**
 * Who imports something that a module does not export. The browser only tells the name and the
 * address of that module.
 */
export async function findImporter(
  { environments, config }: ViteDevServer,
  root: string,
  load: (id: string) => string | undefined,
  url: string,
  name: string,
): Promise<Importer | undefined> {
  const { moduleGraph } = environments.client;
  const plain = url.replace(/([?&])t=\d+(&|$)/, "$1").replace(/[?&]$/, "");
  const module = await moduleGraph.getModuleByUrl(plain).catch(() => undefined);
  if (!module) return;
  const shown = (path: string) => relative(root, path).split(sep).join("/");
  for (const importer of module.importers) {
    const { id, file } = importer;
    if (!id || !file || file.includes("/node_modules/")) continue;
    const source =
      load(id) ?? (await readFile(file, "utf8").catch(() => undefined));
    if (!source) continue;
    for (const { from, ...place } of importsOf(source, name))
      if (await leadsTo(from, id, module))
        return { path: shown(file), from, ...place };
  }
  return;

  async function leadsTo(
    from: string,
    id: string,
    { id: target, file }: EnvironmentModuleNode,
  ) {
    const resolved = await environments.client.pluginContainer
      .resolveId(from, id)
      .catch((e: Error) => void config.logger.error(e.message));
    const plain = (path?: string | null) => path?.split("?")[0];
    return (
      !resolved ||
      resolved.id === target ||
      plain(resolved.id) === plain(target) ||
      plain(resolved.id) === file
    );
  }
}
