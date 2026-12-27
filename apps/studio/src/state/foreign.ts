// Components that a copied element uses besides those of Nox, and how another file gets them.
import {
  components,
  fromOf,
  moduleOf,
  moduleOfFile,
  specifierOf,
  type Layer,
  type Model,
  type Project,
} from "../../../../tooling/catalog";
import type { CodeCommand } from "../client/protocol";
import { componentNamed } from "./component";
import { indexOf, subtreeEnd } from "./tree";

type Named = {
  /** What the copied text calls it. */
  tag: string;
  /** What its module exports it as. */
  name: string;
  /** Starts with `/` for a file of the app. */
  module: string;
};
/** What something needs from its file, or why another file cannot have it. */
export type Needs = { uses: Named[]; problem?: string };

type Import = { module: string; name: string; local: string };
/** The values that a file imports. */
export function importsOf(source: string): Import[] {
  const found: Import[] = [];
  for (const [, clause, , module] of source.matchAll(
    /^\s*import\s+(?!type\s+[\w${*])([^"';]*?)\s+from\s*(["'])(.+?)\2/gm,
  )) {
    const [, own] = /^([\w$]+)/.exec(clause) ?? [];
    if (own) found.push({ module, name: "default", local: own });
    for (const part of (/\{([^}]*)\}/.exec(clause)?.[1] ?? "").split(",")) {
      const [, name, local] =
        /^\s*([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(part) ?? [];
      if (name) found.push({ module, name, local: local ?? name });
    }
  }
  return found;
}

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
/** `model` and `source` are of the file that they were copied from. */
export function needsOf(
  model: Model,
  source: string,
  project: Project,
  ids: readonly string[],
): Needs {
  const { layers, file } = model;
  const imports = importsOf(source);
  const uses = new Map<string, Named>();
  let problem: string | undefined;
  for (const id of ids) {
    const index = indexOf(layers, id);
    for (const layer of layers.slice(index, subtreeEnd(layers, index))) {
      const { name: tag } = layer;
      if (layer.local) {
        const own = componentNamed(model, tag);
        const [name] = own?.exports ?? [];
        if (name) uses.set(tag, { tag, name, module: moduleOfFile(file) });
        else
          problem ??= `${tag} can only be used in ${fileName(file)}, because that file does not export it.`;
      } else if (layer.external) {
        const from = imports.find((i) => i.local === tag);
        if (!from) {
          problem ??= `Studio cannot tell how another file would import ${tag}.`;
          continue;
        }
        const module = moduleOf(project, file, from.module);
        uses.set(tag, { tag, name: from.name, module });
      }
    }
  }
  return { uses: [...uses.values()], problem };
}

/** The commands that import what the text needs, and the text with the names of this file. */
export function bring(
  uses: readonly Named[],
  texts: readonly string[],
  { file, source, project }: { file: string; source: string; project: Project },
) {
  const imports = importsOf(source);
  const modules = imports.map((i) => i.module);
  const isTaken = (name: string) =>
    new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$")}(?![\\w$])`).test(
      source,
    );
  const commands: CodeCommand[] = [];
  const calls = new Map<string, string>();
  const add = (module: string, name: string, local: string) =>
    commands.push({
      type: "add_import",
      module,
      name,
      ...(local !== name && { alias: local }),
    });
  for (const { tag, name, module } of uses) {
    if (module === moduleOfFile(file)) continue;
    const known = imports.find(
      (i) => i.name === name && moduleOf(project, file, i.module) === module,
    );
    if (known) {
      calls.set(tag, known.local);
      continue;
    }
    let local = tag;
    for (let n = 2; isTaken(local); n++) local = `${tag}${n}`;
    calls.set(tag, local);
    // What the types do not know is a component, and those are in such files.
    const from = !module.startsWith("/")
      ? module
      : (project.components.find((c) => c.modules.includes(module))?.from ??
        fromOf(project, `${module.slice(1)}.tsx`, modules));
    add(specifierOf(project, file, from, modules), name, local);
  }
  const nox = new Set<string>();
  const renamed = texts.map((text) =>
    text.replace(/(<\/?)([A-Z][\w$]*)(?=[\s/>])/g, (_, open, tag) => {
      const used = uses.some((u) => u.tag === tag);
      if (!used && Object.hasOwn(components, tag)) nox.add(tag);
      return open + (calls.get(tag) ?? tag);
    }),
  );
  for (const name of nox) add("@lesomnus/nox", name, name);
  return { commands, texts: renamed };
}
