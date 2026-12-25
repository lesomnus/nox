import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import type * as TS from "typescript";
import {
  moduleOf,
  type Project,
  type ProjectComponent,
  type PropField,
} from "../../../tooling/catalog";
import type { ComponentSetup } from "../package/index.mjs";

/** A component of the app with what only the page of Studio needs. */
export type AppComponent = ProjectComponent & {
  label: string;
  group: string;
  /** Not in the palette, by the configuration or because another entry has it. */
  hidden?: boolean;
  /** Properties that the inspector leaves out. */
  hiddenProps: string[];
  /** Why it cannot be inserted. */
  problem?: string;
  presetLabels: string[];
};
export type AppProject = Omit<Project, "components"> & {
  components: AppComponent[];
};
type Field = PropField & { name: string };

const slashes = (path: string) => path.split(sep).join("/");
const plain = (path: string) =>
  path
    .replace(/\.d\.[mc]?ts$/, "")
    .replace(/\.[mc]?[jt]sx?$/, "")
    .replace(/(?<=.)\/index$/, "");
const words = (name: string) =>
  name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/^./, (first) => first.toUpperCase())
    .replace(/ ([A-Z])(?=[a-z])/g, (part) => part.toLowerCase());

/** `plan-badge` becomes `PlanBadge`. */
const moduleName = (path: string) =>
  path
    .split("/")
    .at(-1)!
    .replace(/(^|[^a-z\d]+)([a-z\d])/gi, (_, __, c: string) => c.toUpperCase())
    .replace(/\W/g, "");
/** What a default export is called in its module. */
const ownName = ({ declarations }: TS.Symbol) =>
  (declarations?.[0] as { name?: { text?: string } } | undefined)?.name?.text;

/** Attributes of HTML worth showing when a component takes everything that its element does. */
const COMMON = new Set([
  "id",
  "className",
  "title",
  "href",
  "src",
  "alt",
  "placeholder",
  "disabled",
]);
const MAX_FIELDS = 60;

/** JSX for a property. `code` is an expression. */
function attribute(name: string, code: string) {
  if (code === "true") return name;
  return /^"[^"\\{}<>&\n]*"$/.test(code)
    ? `${name}=${code}`
    : `${name}={${code}}`;
}
const template = (props: Record<string, string>, content?: string) => {
  const list = Object.entries(props).map(([n, code]) => attribute(n, code));
  const open = ["<{tag}", ...list].join(" ");
  return content === undefined ? `${open} />` : `${open}>${content}</{tag}>`;
};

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

type Request = {
  root: string;
  /** The screens, as paths from the root. */
  screens: readonly string[];
  configured?: Readonly<Record<string, ComponentSetup>>;
  viteAlias?: unknown;
};
/** What a screen takes, as its types say. */
export type ScreenProp = { name: string; type: string; optional: boolean };
type Found = {
  project: AppProject;
  screenProps: Record<string, ScreenProp[]>;
  notices: string[];
};

function typescript(root: string): typeof TS | undefined {
  // The compiler of the app, or the one that Studio is developed with.
  for (const from of [join(root, "package.json"), import.meta.url])
    try {
      const ts = createRequire(from)("typescript") as typeof TS;
      if (typeof ts.createProgram === "function") return ts;
    } catch {
      // The next one.
    }
}

/** The settings of the first project that covers a file. A solution only refers to others. */
function settings(ts: typeof TS, root: string, file: string) {
  const path = ts.findConfigFile(root, ts.sys.fileExists);
  const read = (config: string): TS.ParsedCommandLine | undefined =>
    ts.getParsedCommandLineOfConfigFile(
      config,
      {},
      { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} },
    );
  const first = path ? read(path) : undefined;
  const all = [
    first,
    ...(first?.projectReferences ?? []).map(({ path }) =>
      read(ts.resolveProjectReferencePath({ path })),
    ),
  ].filter((c) => !!c);
  return (
    all.find((c) => c.fileNames.some((f) => resolve(f) === resolve(file))) ??
    first
  );
}

/** Finds the components that the screens import, and what the compiler knows about them. */
async function scan(request: Request): Promise<Found & { files: string[] }> {
  const { root, screens, configured = {}, viteAlias } = request;
  const notices: string[] = [];
  const nothing = (reason: string) => ({
    project: { components: [], aliases: aliasesOf(root, viteAlias) },
    screenProps: {},
    notices: [reason],
    files: [],
  });
  const ts = typescript(root);
  if (!ts)
    return nothing(
      "Studio found no TypeScript in this project, so it cannot tell what the components of the app take. Install typescript to edit them.",
    );
  const paths = screens.map((path) => join(root, path));
  const config = settings(ts, root, paths[0] ?? root);
  const options: TS.CompilerOptions = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    ...config?.options,
    noEmit: true,
    composite: false,
    incremental: false,
    skipLibCheck: true,
  };
  const { pathsBasePath } = options as { pathsBasePath?: string };
  const aliases = aliasesOf(
    root,
    viteAlias,
    options.paths,
    options.baseUrl ?? pathsBasePath,
  );
  // Components of the configuration may be on no screen yet. A file that does not exist imports
  // them.
  const extra = join(root, "__nox-studio__.tsx");
  const wanted = Object.keys(configured).map((key) => {
    const [module, name = "default"] = key.split("#");
    const local =
      existsSync(join(root, module)) || /^[./]/.test(module)
        ? "./" + plain(module.replace(/^\.?\//, ""))
        : module;
    return { key, module: local, name };
  });
  const code = wanted
    .map(
      (w, i) =>
        `import { ${w.name} as C${i} } from ${JSON.stringify(w.module)};`,
    )
    .join("\n");
  const host = ts.createCompilerHost(options, true);
  const { getSourceFile, fileExists, readFile: readText } = host;
  host.fileExists = (path) => path === extra || fileExists(path);
  host.readFile = (path) => (path === extra ? code : readText(path));
  host.getSourceFile = (path, ...rest) =>
    path === slashes(extra)
      ? ts.createSourceFile(path, code, ts.ScriptTarget.ESNext, true)
      : getSourceFile(path, ...rest);
  const program = ts.createProgram(
    [
      slashes(extra),
      ...paths,
      ...(config?.fileNames ?? []).filter((f) => /\.d\.ts$/.test(f)),
    ],
    options,
    host,
  );
  const checker = program.getTypeChecker();
  const ambient = (symbol: TS.Symbol) =>
    (symbol.declarations ?? []).every((d) =>
      /\/node_modules\/(@types\/react|csstype|typescript)\//.test(
        slashes(d.getSourceFile().fileName),
      ),
    );

  /** The type of the properties, or nothing if it is no component. */
  function propsOf(type: TS.Type): TS.Type | undefined {
    for (const signature of type.getCallSignatures()) {
      const { parameters } = signature;
      if (parameters.length > 2) continue;
      const result = checker.typeToString(signature.getReturnType());
      if (!/\b(Element|ReactElement|ReactNode|ReactPortal)\b/.test(result))
        continue;
      return parameters[0]
        ? checker.getTypeOfSymbol(parameters[0])
        : checker.getVoidType();
    }
    for (const signature of type.getConstructSignatures()) {
      const instance = signature.getReturnType();
      const props = instance.getProperty("props");
      if (props && instance.getProperty("render"))
        return checker.getTypeOfSymbol(props);
    }
  }
  const partsOf = (type: TS.Type) => (type.isUnion() ? type.types : [type]);
  const takes = (type: TS.Type, kind: TS.Type) =>
    checker.isTypeAssignableTo(kind, type);

  function fieldOf(type: TS.Type): PropField | undefined {
    const now = checker.getNonNullableType(type);
    if (now.flags & (ts!.TypeFlags.Any | ts!.TypeFlags.Unknown)) return;
    const parts = partsOf(now);
    if (parts.every((p) => p.flags & ts!.TypeFlags.BooleanLike))
      return { kind: "boolean" };
    if (parts.every((p) => p.isStringLiteral()))
      return {
        kind: "choice",
        options: parts.map((p) => (p as TS.StringLiteralType).value),
      };
    if (takes(now, checker.getStringType())) {
      const elements = parts.some((p) => p.getProperty("props"));
      return elements ? { kind: "text", slot: true } : { kind: "text" };
    }
    if (takes(now, checker.getNumberType()))
      return { kind: "number", signed: true };
  }
  /** Code of a value that the type allows, for what has to be there. */
  function sample(type: TS.Type, name: string, depth = 0): string | undefined {
    const now = checker.getNonNullableType(type);
    const flags = ts!.TypeFlags;
    if (now.flags & (flags.Any | flags.Unknown)) return "undefined";
    const field = fieldOf(now);
    if (field?.kind === "text") return JSON.stringify(words(name));
    if (field?.kind === "choice") return JSON.stringify(field.options[0]);
    if (field?.kind === "number") return "0";
    if (field?.kind === "boolean")
      return takes(now, checker.getFalseType()) ? "false" : "true";
    for (const part of partsOf(now)) {
      if (part.isStringLiteral() || part.isNumberLiteral())
        return JSON.stringify(part.value);
      if (part.flags & flags.StringLike) return JSON.stringify(words(name));
      if (part.flags & flags.NumberLike) return "0";
      if (checker.isTupleType(part)) continue;
      if (checker.isArrayType(part)) return "[]";
      const [call] = part.getCallSignatures();
      if (call) {
        const result = checker.typeToString(call.getReturnType());
        if (/^(void|undefined|unknown|any)$/.test(result)) return "() => {}";
        if (/^Promise<(void|unknown|any)>$/.test(result))
          return "async () => {}";
        continue;
      }
      if (!(part.flags & flags.Object) || part.isClass() || depth > 2) continue;
      const members = checker
        .getPropertiesOfType(part)
        .filter((p) => !(p.flags & ts!.SymbolFlags.Optional))
        .map((p) => {
          const value = sample(checker.getTypeOfSymbol(p), p.name, depth + 1);
          const key = /^[\w$]+$/.test(p.name) ? p.name : JSON.stringify(p.name);
          return value && `${key}: ${value}`;
        });
      if (members.length > 12 || members.some((m) => !m)) continue;
      return members.length ? `{ ${members.join(", ")} }` : "{}";
    }
  }

  const components: AppComponent[] = [];
  const bySymbol = new Map<TS.Symbol, AppComponent[]>();
  const files = program
    .getSourceFiles()
    .map((f) => f.fileName)
    .filter((f) => f !== slashes(extra) && !/\/node_modules\//.test(f));
  const specifiers = files.flatMap((f) =>
    (program.getSourceFile(f)?.statements ?? []).flatMap((s) =>
      ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier)
        ? [s.moduleSpecifier.text]
        : [],
    ),
  );
  const own = specifiers.filter(
    (s) => /^\.\.?\//.test(s) || aliases.some(([name]) => s.startsWith(name)),
  );
  const ending = own.some((s) => /\.tsx?$/.test(s))
    ? "source"
    : own.some((s) => /\.jsx?$/.test(s))
      ? ".js"
      : "";

  function add(
    symbol: TS.Symbol,
    at: TS.Node,
    file: string,
    specifier: string,
    name: string,
    local: string,
    setup?: ComponentSetup,
  ) {
    const target =
      symbol.flags & ts!.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol;
    const from = slashes(relative(root, file));
    const written = moduleOf({ components: [], aliases }, from, specifier);
    let module = written;
    let source = specifier;
    if (written.startsWith("/")) {
      const { resolvedModule } = ts!.resolveModuleName(
        specifier,
        file,
        options,
        host,
      );
      if (!resolvedModule) return;
      const path = slashes(relative(root, resolvedModule.resolvedFileName));
      if (path.startsWith("..") || path.includes("node_modules/")) return;
      module = "/" + plain(path);
      source = !ending
        ? module
        : "/" + (ending === "source" ? path : path.replace(/\.\w+$/, ".js"));
    }
    if (/^(react|react-dom|@lesomnus\/nox)(\/|$)/.test(module)) return;
    const modules = [...new Set([module, written])];
    const known = bySymbol.get(target) ?? [];
    const same = known.find((c) => c.export === name);
    if (same) {
      same.modules = [...new Set([...same.modules, ...modules])];
      return same;
    }
    const type = checker.getTypeOfSymbolAtLocation(target, at);
    const props = propsOf(type);
    if (!props) return;
    const shown =
      name === "default"
        ? [ownName(target), target.name, local, moduleName(module)].find((n) =>
            /^[A-Z]/.test(n ?? ""),
          )
        : name;
    if (!shown || !/^[A-Z]/.test(shown)) return;
    const fields: Field[] = [];
    const needed: Record<string, string> = {};
    const unknown: string[] = [];
    let children: TS.Symbol | undefined;
    const hiddenProps = [...(setup?.hidden ?? [])];
    for (const prop of checker.getPropertiesOfType(props)) {
      const { name } = prop;
      if (name === "children") children = prop;
      if (["children", "key", "ref"].includes(name)) continue;
      const isInherited = ambient(prop);
      const optional = !!(prop.flags & ts!.SymbolFlags.Optional);
      if (isInherited && optional && !COMMON.has(name)) continue;
      const type = checker.getTypeOfSymbol(prop);
      const field = fieldOf(type);
      if (!optional) {
        const code =
          sample(type, name) ??
          (takes(type, checker.getNullType()) ? "null" : undefined);
        if (code !== undefined) needed[name] = code;
        else unknown.push(name);
      }
      if (field && /^[A-Za-z][\w:-]*$/.test(name) && fields.length < MAX_FIELDS)
        fields.push({ name, ...field, ...(!optional && { required: true }) });
    }
    for (const [name, value] of Object.entries(setup?.props ?? {}))
      needed[name] = JSON.stringify(value);
    const missing = unknown.filter((n) => !(n in needed));
    const accepted = children && checker.getTypeOfSymbol(children);
    const isAny =
      !!accepted &&
      !!(accepted.flags & (ts!.TypeFlags.Any | ts!.TypeFlags.Unknown));
    const takesText =
      !!accepted && (isAny || takes(accepted, checker.getStringType()));
    const holds =
      setup?.children ??
      (!accepted
        ? "none"
        : isAny ||
            partsOf(accepted).some((p) => p.getProperty("props")) ||
            /ReactNode|Element/.test(checker.typeToString(accepted))
          ? "any"
          : takesText
            ? "text"
            : "none");
    const label = setup?.label ?? words(shown);
    const text = holds !== "none" && (takesText || !!setup?.children);
    const isNeeded = children && !(children.flags & ts!.SymbolFlags.Optional);
    const id = `${module}#${name}`;
    const component: AppComponent = {
      id,
      name: shown,
      export: name,
      modules,
      from: source,
      container: holds === "any",
      text,
      fields,
      template: template(
        needed,
        text && (holds === "text" || isNeeded)
          ? label.replace(/[<>{}&]/g, "")
          : undefined,
      ),
      ...(setup?.parents && { parents: [...setup.parents] }),
      ...(setup?.presets?.length && {
        presets: setup.presets.map((p, i) => ({
          id: `${id}:${i}`,
          template:
            p.jsx ??
            template(
              {
                ...needed,
                ...Object.fromEntries(
                  Object.entries(p.props ?? {}).map(([n, v]) => [
                    n,
                    JSON.stringify(v),
                  ]),
                ),
              },
              p.content?.replace(/[<>{}&]/g, ""),
            ),
        })),
      }),
      label,
      group: setup?.group ?? "This project",
      ...((known.length || setup?.insert === false) && { hidden: true }),
      hiddenProps,
      ...(missing.length && {
        problem: `${shown} needs ${missing.join(", ")}, which Studio cannot make up. Give it in the \`components\` of nox-studio.config.ts.`,
      }),
      presetLabels: (setup?.presets ?? []).map((p) => p.label),
    };
    components.push(component);
    bySymbol.set(target, [...known, component]);
    return component;
  }

  for (const path of [extra, ...paths]) {
    const file = program.getSourceFile(slashes(path));
    for (const statement of file?.statements ?? []) {
      if (!ts.isImportDeclaration(statement)) continue;
      const { importClause, moduleSpecifier } = statement;
      if (!importClause || importClause.isTypeOnly) continue;
      const { text: specifier } = moduleSpecifier as TS.StringLiteral;
      const names: [TS.Identifier, string][] = [];
      if (importClause.name) names.push([importClause.name, "default"]);
      const bindings = importClause.namedBindings;
      if (bindings && ts.isNamedImports(bindings))
        for (const e of bindings.elements)
          if (!e.isTypeOnly)
            names.push([e.name, (e.propertyName ?? e.name).text]);
      if (path === extra) {
        const { key } = wanted[file!.statements.indexOf(statement)];
        const [id, name] = names[0];
        const symbol = checker.getSymbolAtLocation(id);
        const added =
          symbol &&
          add(symbol, id, path, specifier, name, "", configured[key]);
        if (!added)
          notices.push(
            `The configuration names ${key}, which Studio did not find or which is no component.`,
          );
        continue;
      }
      for (const [id, name] of names) {
        const symbol = checker.getSymbolAtLocation(id);
        if (symbol) add(symbol, id, path, specifier, name, id.text);
      }
      if (bindings && ts.isNamespaceImport(bindings)) {
        const symbol = checker.getSymbolAtLocation(bindings.name);
        const module = symbol && checker.getAliasedSymbol(symbol);
        for (const item of module ? checker.getExportsOfModule(module) : [])
          if (/^[A-Z]/.test(item.name))
            add(item, bindings.name, path, specifier, item.name, item.name);
      }
    }
  }
  const screenProps: Record<string, ScreenProp[]> = {};
  for (const path of screens) {
    const file = program.getSourceFile(slashes(join(root, path)));
    const module = file && checker.getSymbolAtLocation(file);
    if (!module) continue;
    const plainName = (name: string) => name.replace(/\W/g, "").toLowerCase();
    const own = plainName(
      path
        .split("/")
        .at(-1)!
        .replace(/\.tsx$/, ""),
    );
    // The same choice as `componentOf` in `src/client/setup.ts`.
    const exported = checker
      .getExportsOfModule(module)
      .filter(({ name }) => name === "default" || /^[A-Z]/.test(name));
    const chosen =
      exported.find(({ name }) => name === "default") ??
      exported.find(({ name }) => plainName(name) === own) ??
      exported[0];
    const props =
      chosen && propsOf(checker.getTypeOfSymbolAtLocation(chosen, file));
    const list = (props ? checker.getPropertiesOfType(props) : [])
      .filter((p) => !ambient(p))
      .slice(0, 40)
      .map((p) => ({
        name: p.name,
        type: checker
          .typeToString(checker.getTypeOfSymbol(p), file)
          .slice(0, 200),
        optional: !!(p.flags & ts.SymbolFlags.Optional),
      }));
    if (list.length) screenProps[path] = list;
  }
  return { project: { components, aliases }, screenProps, notices, files };
}

const stamp = (file: string) => {
  try {
    const { mtimeMs, size } = statSync(file);
    return `${file}:${mtimeMs}:${size}`;
  } catch {
    return `${file}:none`;
  }
};

/**
 * The components of the app. The compiler takes seconds for a large one, so the answer is kept in
 * `cache` until a file that it depends on changes.
 */
export async function findComponents(
  request: Request,
  cache?: string,
): Promise<Found> {
  const { root } = request;
  const keyOf = (files: string[]) =>
    createHash("sha256")
      .update(JSON.stringify(request))
      .update(stamp(import.meta.filename ?? ""))
      .update(
        ["package.json", "tsconfig.json", "node_modules/.package-lock.json"]
          .map((f) => stamp(join(root, f)))
          .concat(files.map(stamp))
          .join("\n"),
      )
      .digest("hex");
  const path = cache && join(cache, "components.json");
  if (path)
    try {
      const { key, files, found } = JSON.parse(await readFile(path, "utf8"));
      if (key === keyOf(files)) return found;
    } catch {
      // There is none yet, or it is from another version.
    }
  const { files, ...found } = await scan(request);
  if (path) {
    await mkdir(dirname(path), { recursive: true });
    const content = JSON.stringify({ key: keyOf(files), files, found });
    await writeFile(path, content);
  }
  return found;
}
