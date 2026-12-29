import type { PropField } from "./fields";

/**
 * A component of the app that an editor offers next to those of Nox. The scanner in
 * `apps/studio/vite/components.ts` finds them, and the engines get them with the catalog.
 */
export type ProjectComponent = {
  /** What an `insert` command names: the module and the export, such as `/src/card#Card`. */
  id: string;
  name: string;
  /** The exported name, or `default`. */
  export: string;
  /**
   * The modules that export it. Those of the app start with `/`, from its root and without an
   * extension. Others are names of packages.
   */
  modules: string[];
  /** What a new import names, with the extension that the app writes: `/src/card.js`. */
  from: string;
  /** Whether it takes any children, and not only text. */
  container: boolean;
  /** Whether text between the tags is edited as `content`. */
  text: boolean;
  fields: (PropField & { name: string })[];
  /** JSX with `{tag}` in place of its name in the file. */
  template: string;
  /** Other ways to insert it, by what an `insert` command names. */
  presets?: { id: string; template: string }[];
  /** The tag of HTML that it always renders around everything else, if its source says so. */
  root?: string;
  /** The names of the layers it can be put into. Any container without them. */
  parents?: string[];
  /** Whether the configuration says what goes inside, whatever the source does. */
  decided?: boolean;
};
export type Project = {
  components: ProjectComponent[];
  /**
   * What the files declare that are open in the editor, also what they do not export. A layer of the
   * same file is found by the name of the declaration and the first of `modules`, which is the file.
   */
  locals?: ProjectComponent[];
  /** How a file can name a directory of the app: `["@/", "/src/"]`. */
  aliases: [string, string][];
  /** How most files of the app import others, for one that has no such import yet. */
  imports?: {
    /** What they write at the end of a module. `.tsx` stands for the extension that it has. */
    ending: "" | ".js" | ".tsx";
    /** Whether they use an alias for another directory. */
    alias: boolean;
  };
};
export const noProject: Project = { components: [], aliases: [] };

/** The path that a relative one means in a file. Both are relative to the root. */
export function pathFrom(file: string, relative: string) {
  const steps = file.split("/").slice(0, -1);
  for (const step of relative.split("/"))
    if (step === "..") steps.pop();
    else if (step && step !== ".") steps.push(step);
  return steps.join("/");
}
/** How a file names a path relative to itself. */
export function relativeTo(file: string, path: string) {
  const from = file.split("/").slice(0, -1);
  const to = path.split("/");
  while (from.length && to.length > 1 && from[0] === to[0]) {
    from.shift();
    to.shift();
  }
  return (from.length ? "../".repeat(from.length) : "./") + to.join("/");
}

/** The module that an import in a file of the app means. `file` is relative to the root. */
export function moduleOf(project: Project, file: string, specifier: string) {
  let path: string | undefined;
  if (/^\.\.?(\/|$)/.test(specifier)) path = "/" + pathFrom(file, specifier);
  else
    for (const [name, target] of project.aliases)
      if (specifier.startsWith(name)) {
        path = target + specifier.slice(name.length);
        break;
      }
  return (path ?? specifier)
    .replace(/\.[jt]sx?$/, "")
    .replace(/(?<=.)\/index$/, "");
}
const isCode = /\.[jt]sx?$/;
/** The component that a layer is a use of, whether its file imports or declares it. */
export const componentOfLayer = <C extends ProjectComponent>(
  { components, locals = [] }: { components: C[]; locals?: C[] },
  { project, local }: { project?: string; local?: boolean },
) =>
  project === undefined
    ? undefined
    : (local ? locals : components).find((c) => c.id === project);
/** The module that a file of the app is. */
export const moduleOfFile = (file: string) =>
  `/${file}`.replace(/\.[jt]sx?$/, "").replace(/(?<=.)\/index$/, "");

/** The imports of other code of the app. */
const ownOf = (aliases: Project["aliases"], used: readonly string[]) =>
  used.filter(
    (u) =>
      (/^\.\.?\//.test(u) || aliases.some(([name]) => u.startsWith(name))) &&
      // A style sheet or a picture always has one.
      (isCode.test(u) || !/\.\w+$/.test(u)),
  );
/** What a new import of a file names, as `from` of a component does. `path` is relative to the root. */
export function fromOf(
  { aliases, imports }: Project,
  path: string,
  used: readonly string[],
) {
  const own = ownOf(aliases, used);
  const ending = !own.length
    ? (imports?.ending ?? "")
    : own.some((u) => !isCode.test(u))
      ? ""
      : own.some((u) => /\.tsx?$/.test(u))
        ? ".tsx"
        : ".js";
  if (!ending) return moduleOfFile(path);
  return `/${ending === ".js" ? path.replace(isCode, ".js") : path}`;
}
/** With an extension if the file writes those, whatever the rest of the app does. */
function ending(
  module: string,
  aliases: Project["aliases"],
  used: readonly string[],
) {
  const own = ownOf(aliases, used);
  if (!own.length) return module;
  if (own.some((u) => !isCode.test(u))) return module.replace(isCode, "");
  return isCode.test(module) || own.some((u) => /\.tsx?$/.test(u))
    ? module
    : `${module}.js`;
}
/** How a file imports a module: like its other imports, or relative to itself. */
export function specifierOf(
  project: Project,
  file: string,
  module: string,
  used: readonly string[],
) {
  if (!module.startsWith("/")) return module;
  module = ending(module, project.aliases, used);
  const folder = (path: string) => path.split("/").slice(0, -1).join("/");
  const isNear = folder(file) === folder(module.slice(1));
  const isFirst = !ownOf(project.aliases, used).length;
  if (!isNear || !used.some((u) => u.startsWith("./")))
    for (const [name, target] of project.aliases)
      if (
        module.startsWith(target) &&
        (used.some((u) => u.startsWith(name)) ||
          (isFirst && !isNear && project.imports?.alias))
      )
        return name + module.slice(target.length);
  return relativeTo(file, module.slice(1));
}
