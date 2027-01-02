import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve } from "node:path";
import type { Checked, TypeProblem } from "./type-check";
import type * as TS from "typescript";
import {
  moduleOf,
  moduleOfFile,
  noProject,
  type Project,
  type PropField,
  type Variant,
} from "../../../tooling/catalog";
import {
  constant,
  defaultsIn,
  frozen,
  type Plain,
} from "../src/source/defaults";
import type { ComponentSetup } from "../package/index.mjs";
import {
  aliasesOf,
  slashes,
  type AppComponent,
  type Found,
  type Request,
  type Scanned,
  type ScreenProp,
} from "./components";

type Field = PropField & { name: string };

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

/**
 * The settings of the first project that covers a file. A solution only refers to others. `seen`
 * gets the files that say so.
 */
function settings(
  ts: typeof TS,
  root: string,
  file: string,
  seen: Set<string>,
) {
  const path = ts.findConfigFile(root, ts.sys.fileExists);
  const read = (config: string): TS.ParsedCommandLine | undefined =>
    ts.getParsedCommandLineOfConfigFile(
      config,
      {},
      {
        ...ts.sys,
        readFile(path: string) {
          seen.add(path);
          return ts.sys.readFile(path);
        },
        onUnRecoverableConfigFileDiagnostic: () => {},
      },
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

/** How deep the parts of a property are described. */
const MAX_DEPTH = 3;
const MAX_MEMBERS = 24;
const MAX_VARIANTS = 12;

/** What stays while the files change, so that only those have to be read again. */
type Service = {
  ts: typeof TS;
  options: TS.CompilerOptions;
  aliases: [string, string][];
  /** Files with types that no import names. */
  ambient: string[];
  /** The settings, and what they were read from. */
  configs: string[];
  settings: string;
  languages: TS.LanguageService;
  host: TS.LanguageServiceHost & TS.ModuleResolutionHost;
  /** What each file imports, by path. */
  imports: Map<string, { version: string; names: string[] }>;
  /** The files that a scan starts from. */
  roots: string[];
  /** Imports the components of the configuration, which may be on no screen yet. */
  extra: { path: string; code: string };
  /** Files as a draft has them, by path. */
  drafts: Map<string, string>;
  /** Something was added or removed, so imports may mean another file. */
  moved: boolean;
  stamps: Map<string, string>;
};

const stampOf = (path: string) => {
  try {
    const { mtimeMs, size } = statSync(path);
    return `${mtimeMs}:${size}`;
  } catch {
    return "none";
  }
};
const hashOf = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const revisions = new WeakMap<TS.SourceFile, string>();
/** The revision of a file as the types were read from it, as the edit server counts them. */
function revisionOf(file: TS.SourceFile) {
  const known = revisions.get(file) ?? hashOf(file.text);
  revisions.set(file, known);
  return known;
}
/** What is declared and not used yet is no reason to stop. */
const UNUSED = new Set([6133, 6138, 6192, 6196, 6198, 6199, 6205]);
const isInstalled = (path: string) => /\/node_modules\//.test(path);
const read = (path: string) =>
  existsSync(path) ? readFileSync(path, "utf8") : "";

/**
 * How many files outside of a draft are checked with it, at most. In an app with 283 files, half of
 * those that are imported have at most 2 importers and all but three have at most 40. 40 take about
 * 3 seconds more there, and an agent waits for 12 at first and for 3 after a check that took longer.
 */
const MAX_IMPORTERS = 40;

/** The errors of one file. `name` is what the answer calls it. */
function errorsIn(
  ts: typeof TS,
  program: TS.Program,
  path: string,
  name: string,
): TypeProblem[] {
  const file = program.getSourceFile(path);
  if (!file) return [];
  const found = [
    ...program.getSyntacticDiagnostics(file),
    ...program.getSemanticDiagnostics(file),
    ...(program.getCompilerOptions().declaration
      ? program.getDeclarationDiagnostics(file)
      : []),
  ]
    .filter(
      (d) => d.category === ts.DiagnosticCategory.Error && !UNUSED.has(d.code),
    )
    .map((d) => ({
      path: name,
      line: (d.file?.getLineAndCharacterOfPosition(d.start ?? 0).line ?? 0) + 1,
      message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
      // The name of an element is wrong in both of its tags.
      again:
        !!d.file && /<\/\s*$/.test(d.file.text.slice(0, d.start).slice(-9)),
    }));
  return found
    .filter(
      ({ again, message }) =>
        !again || !found.some((f) => !f.again && f.message === message),
    )
    .map(({ again: _, ...problem }) => problem);
}

/**
 * What a file offers to others, as the text of its declarations. The compiler finds out in the same
 * way which files it has to look at again.
 */
function declarationsOf(program: TS.Program, path: string) {
  const file = program.getSourceFile(path);
  if (!file) return;
  let text: string | undefined;
  // The last parameter is not in its types. Without it, `noEmit` counts.
  const emit = program.emit as (
    ...of: [...Parameters<TS.Program["emit"]>, force: boolean]
  ) => TS.EmitResult;
  const write: TS.WriteFileCallback = (name, written) => {
    if (/\.d\.[cm]?ts$/.test(name)) text = written;
  };
  emit(file, write, undefined, true, undefined, true);
  // A file that has nothing but declarations is its own.
  return text ?? file.text;
}

/** How many of the files that lead to a draft are read for it. Most of them import it indirectly. */
const MAX_READ = 2 * MAX_IMPORTERS;
/**
 * When to begin with no more files outside of a draft. An agent would otherwise not hear in time
 * what is wrong in the draft itself.
 */
const MAX_MS = 6000;

/** Which files of the app import which others. Their text says so, and needs no types. */
function importersIn(service: Service) {
  const { ts, options, host } = service;
  const inside = `${slashes(host.getCurrentDirectory())}/`;
  const cache = ts.createModuleResolutionCache(inside, (path) => path, options);
  const namesIn = (text: string) => [
    ...new Set(
      ts.preProcessFile(text, true, true).importedFiles.map((f) => f.fileName),
    ),
  ];
  const resolved = (name: string, from: string) =>
    ts.resolveModuleName(name, from, options, host, cache).resolvedModule
      ?.resolvedFileName;
  const importers = new Map<string, Set<string>>();
  const known = new Set<string>();
  return {
    add(paths: readonly string[]) {
      for (const path of paths) {
        // What is installed does not import the app, and nobody here can change another project.
        if (known.has(path) || isInstalled(path) || !path.startsWith(inside))
          continue;
        known.add(path);
        if (path === service.extra.path) continue;
        const version = host.getScriptVersion(path);
        let of = service.imports.get(path);
        if (of?.version !== version) {
          of = { version, names: namesIn(host.readFile(path) ?? "") };
          service.imports.set(path, of);
        }
        for (const name of of.names) {
          const target = resolved(name, path);
          if (!target || isInstalled(target)) continue;
          const from = importers.get(target) ?? new Set();
          importers.set(target, from.add(path));
        }
      }
    },
    /** Everything that leads to these files, with the nearest first. */
    leadingTo(paths: readonly string[]) {
      const all = new Set(paths);
      for (const path of all) {
        for (const from of importers.get(path) ?? []) all.add(from);
        if (all.size > MAX_READ) break;
      }
      return [...all].slice(0, MAX_READ);
    },
    of: (path: string): ReadonlySet<string> => importers.get(path) ?? new Set(),
    /**
     * Whether a file hands on what it has from one of `others`, such as with `export *`. Its own
     * declarations are then the same text, whatever is behind it.
     */
    passes: (program: TS.Program, path: string, others: ReadonlySet<string>) =>
      namesIn(declarationsOf(program, path) ?? "").some((name) => {
        const target = resolved(name, path);
        return !!target && target !== path && others.has(target);
      }),
  };
}

/**
 * Finds the components that the screens import, and what the compiler knows about them. It keeps
 * what it read, so the second time takes a fraction of the first.
 */
export class Scanner {
  private service: Service | undefined;

  constructor(private readonly root: string) {}

  /** `moved` tells that files were added or removed since. */
  scan(request: Request, moved = true): Scanned {
    const { root } = this;
    const ts = typescript(root);
    if (!ts)
      return {
        found: {
          project: {
            components: [],
            aliases: aliasesOf(root, request.viteAlias),
          },
          screenProps: {},
          notices: [
            "Studio found no TypeScript that it can use, so it cannot tell what the components of the app take. Install typescript 5 or 6 to edit them.",
          ],
        },
        files: [],
        read: {},
      };
    const paths = request.screens.map((path) => slashes(join(root, path)));
    const wanted = wantedOf(root, request);
    const service = this.open(ts, request, paths);
    service.moved = moved;
    // Those that are installed only change together with the lock file.
    for (const path of service.stamps.keys())
      if (!isInstalled(path)) service.stamps.delete(path);
    service.extra.code = wanted
      .map(
        (w, i) =>
          `import { ${w.name} as C${i} } from ${JSON.stringify(w.module)};`,
      )
      .join("\n");
    service.roots = [service.extra.path, ...paths, ...service.ambient];
    const program = service.languages.getProgram()!;
    return describe(service, program, request, wanted);
  }

  /**
   * The errors that a draft has and its base had not, or nothing without a compiler. They can be in
   * files that the draft does not have, if it changes what those import. The paths are absolute.
   */
  check(request: Request, files: Checked[]): TypeProblem[] | undefined {
    const { root } = this;
    const ts = typescript(root);
    if (!ts) return;
    const began = performance.now();
    const own = files.map(({ path }) => slashes(path));
    // A style sheet or data is nothing to check, but the others can import it.
    const code = own.filter((path) => /\.[cm]?[jt]sx?$/.test(path));
    if (!code.length) return [];
    const service = this.open(ts, request, code);
    for (const path of service.stamps.keys())
      if (!isInstalled(path)) service.stamps.delete(path);
    const programOf = (version: "source" | "base") => {
      service.drafts = new Map(files.map((f, i) => [own[i], f[version]]));
      return service.languages.getProgram()!;
    };
    try {
      service.drafts = new Map(files.map((f, i) => [own[i], f.source]));
      const importers = importersIn(service);
      // What the compiler of the app reads when somebody builds it, and what Studio knows.
      const covered = settings(ts, root, code[0], new Set())?.fileNames ?? [];
      importers.add(covered.map(slashes));
      importers.add(request.screens.map((path) => slashes(join(root, path))));
      service.roots = [
        ...new Set([
          ...(service.roots.length ? service.roots : service.ambient),
          ...importers.leadingTo(code),
        ]),
      ];
      const now = programOf("source");
      let base: TS.Program | undefined;
      const before = () => (base ??= programOf("base"));
      /** What is wrong in a file now and was not. The base is only read for a file with errors. */
      const added = (path: string, name: string) => {
        const found = errorsIn(ts, now, path, name);
        if (!found.length) return [];
        const old = errorsIn(ts, before(), path, name).map((e) => e.message);
        return found.filter(({ message }) => {
          const at = old.indexOf(message);
          if (at >= 0) old.splice(at, 1);
          return at < 0;
        });
      };
      // Other files that the screens import, which the settings of the compiler may not name.
      importers.add(now.getSourceFiles().map((file) => file.fileName));
      const drafted = new Set(code);
      const inside = files.flatMap(({ path }, i) =>
        // The app may leave out some of them, such as JavaScript.
        drafted.has(own[i]) ? added(own[i], path) : [],
      );
      const outside: TypeProblem[] = [];
      const checked = new Set<string>();
      /** What means something else to those that import it than without the draft. */
      const affected = new Set<string>();
      // Those that import a file of the draft come before those that only import one of these.
      const queue = code.filter((path) => importers.of(path).size);
      for (const path of queue) {
        if (!drafted.has(path) && !checked.has(path)) {
          if (checked.size === MAX_IMPORTERS) continue;
          if (performance.now() - began > MAX_MS) break;
          checked.add(path);
          outside.push(...added(path, path));
        }
        // It comes again with everything else that it imports and that is affected.
        if (affected.has(path) || !importers.of(path).size) continue;
        if (
          !importers.passes(now, path, affected) &&
          declarationsOf(now, path) === declarationsOf(before(), path)
        )
          continue;
        affected.add(path);
        queue.push(...importers.of(path));
      }
      return [...inside, ...outside];
    } finally {
      service.drafts = new Map();
    }
  }

  private open(ts: typeof TS, request: Request, paths: string[]): Service {
    const { root, service } = this;
    const lock = join(root, "node_modules/.package-lock.json");
    const settingsOf = (configs: readonly string[]) =>
      [stampOf(lock), ...configs.map(read)].join("\n") +
      JSON.stringify(request.viteAlias);
    if (service && settingsOf(service.configs) === service.settings)
      return service;
    service?.languages.dispose();
    const seen = new Set([join(root, "package.json")]);
    const config = settings(ts, root, paths[0] ?? root, seen);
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
      request.viteAlias,
      options.paths,
      options.baseUrl ?? pathsBasePath,
    );
    const configs = [...seen];
    // A file that does not exist.
    const extra = { path: slashes(join(root, "__nox-studio__.tsx")), code: "" };
    const next: Service = {
      ts,
      options,
      aliases,
      ambient: (config?.fileNames ?? []).filter((f) => /\.d\.ts$/.test(f)),
      configs,
      settings: settingsOf(configs),
      languages: undefined!,
      host: undefined!,
      imports: new Map(),
      roots: [],
      extra,
      drafts: new Map(),
      moved: false,
      stamps: new Map(),
    };
    const { sys } = ts;
    const textOf = (path: string) =>
      path === extra.path
        ? extra.code
        : (next.drafts.get(path) ?? sys.readFile(path));
    const host: Service["host"] & {
      hasInvalidatedResolutions(path: string): boolean;
    } = {
      getCompilationSettings: () => options,
      getScriptFileNames: () => next.roots,
      getScriptVersion(path) {
        if (path === extra.path) return hashOf(extra.code);
        const draft = next.drafts.get(path);
        if (draft !== undefined) return hashOf(draft);
        let stamp = next.stamps.get(path);
        if (!stamp) next.stamps.set(path, (stamp = stampOf(path)));
        return stamp;
      },
      getScriptSnapshot(path) {
        const text = textOf(path);
        return text === undefined
          ? undefined
          : ts.ScriptSnapshot.fromString(text);
      },
      // Not every file has changed, but any may import one that is new.
      hasInvalidatedResolutions: (path) => next.moved && !isInstalled(path),
      getCurrentDirectory: () => root,
      getDefaultLibFileName: (options) => ts.getDefaultLibFilePath(options),
      fileExists: (path) =>
        path === extra.path || next.drafts.has(path) || sys.fileExists(path),
      readFile: textOf,
      readDirectory: sys.readDirectory,
      directoryExists: sys.directoryExists,
      getDirectories: sys.getDirectories,
      realpath: sys.realpath,
      useCaseSensitiveFileNames: () => sys.useCaseSensitiveFileNames,
    };
    next.host = host;
    next.languages = ts.createLanguageService(host);
    return (this.service = next);
  }
}

type Wanted = { key: string; module: string; name: string };
/** The components that the configuration names. */
const wantedOf = (root: string, { configured = {} }: Request): Wanted[] =>
  Object.keys(configured).map((key) => {
    const [module, name = "default"] = key.split("#");
    const local =
      existsSync(join(root, module)) || /^[./]/.test(module)
        ? "./" + plain(module.replace(/^\.?\//, ""))
        : module;
    return { key, module: local, name };
  });

function describe(
  service: Service,
  program: TS.Program,
  request: Request,
  wanted: readonly Wanted[],
): Scanned {
  const { ts, options, aliases, configs } = service;
  const { root, screens, configured = {} } = request;
  const extra = service.extra.path;
  const paths = screens.map((path) => slashes(join(root, path)));
  const notices: string[] = [];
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
  /** The one declaration of what a name stands for, also if another file has it. */
  function declarationOf(name: TS.Node): TS.Declaration | undefined {
    const symbol = checker.getSymbolAtLocation(name);
    const isAlias = symbol && symbol.flags & ts.SymbolFlags.Alias;
    const { declarations } =
      (isAlias ? checker.getAliasedSymbol(symbol) : symbol) ?? {};
    return declarations?.length === 1 ? declarations[0] : undefined;
  }
  const nameOf = (node: TS.Declaration) =>
    ts.getNameOfDeclaration(node)?.getText() ?? "";
  const moduleAt = (file: string) =>
    moduleOfFile(slashes(relative(root, file)));
  /** What `renders` calls a declaration of the app. */
  const keyOf = (node: TS.Declaration) =>
    `${moduleAt(node.getSourceFile().fileName)}#${nameOf(node)}`;
  /** The function behind a component, also inside `memo` and `forwardRef`. */
  function functionOf(
    node: TS.Node | undefined,
  ):
    | TS.FunctionDeclaration
    | TS.FunctionExpression
    | TS.ArrowFunction
    | undefined {
    if (!node) return;
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node)
    )
      return node;
    if (ts.isVariableDeclaration(node))
      return ts.getCombinedNodeFlags(node) & ts.NodeFlags.Const
        ? functionOf(node.initializer)
        : undefined;
    if (ts.isExportAssignment(node) || ts.isParenthesizedExpression(node))
      return functionOf(node.expression);
    if (ts.isIdentifier(node)) return functionOf(declarationOf(node));
    if (
      ts.isCallExpression(node) &&
      /^(React\.)?(memo|forwardRef)$/.test(node.expression.getText())
    )
      return functionOf(node.arguments[0]);
  }
  const bodyOf = (node: TS.Node | undefined): TS.Node | undefined =>
    functionOf(node)?.body;
  /** What a component gives its props if nobody passes them, as far as that is a plain value. */
  function givenIn({ declarations }: TS.Symbol) {
    const component = functionOf(declarations?.[0]);
    return component
      ? defaultsIn(ts, component, meantBy)
      : new Map<string, Plain | undefined>();
  }
  /** The value of a constant, which can come from another file. */
  function meantBy(
    it: TS.Identifier | TS.PropertyAccessExpression,
    depth = 0,
  ): Plain | undefined {
    if (depth > MAX_DEPTH) return;
    const own = ts.isIdentifier(it) ? it : it.expression;
    // What is short for a member of an object is not that member.
    const symbol = ts.isShorthandPropertyAssignment(own.parent)
      ? checker.getShorthandAssignmentValueSymbol(own.parent)
      : checker.getSymbolAtLocation(own);
    if (!symbol) return;
    const { valueDeclaration: node } =
      symbol.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol;
    if (
      !node ||
      !ts.isVariableDeclaration(node) ||
      !node.initializer ||
      !ts.isSourceFile(node.parent.parent.parent) ||
      (node.parent.flags & ts.NodeFlags.BlockScoped) !== ts.NodeFlags.Const
    )
      return;
    const members = frozen(ts, node.initializer);
    const value = ts.isIdentifier(it)
      ? members
        ? undefined
        : node.initializer
      : members?.get(it.name.text);
    return value && constant(ts, value, (next) => meantBy(next, depth + 1));
  }
  /**
   * The tag of HTML that a component always renders around everything else, if it renders any. It
   * can be that of another component whose source is there.
   */
  function rootOf({ declarations }: TS.Symbol): string | undefined {
    const tags = new Set<string | undefined>();
    // One that renders itself adds nothing to what the others of its returns say.
    const seen = new Set<TS.Node>();
    const follow = (declared: TS.Node | undefined) => {
      const body = bodyOf(declared);
      if (!body) return void tags.add(undefined);
      if (seen.has(body)) return;
      seen.add(body);
      if (ts.isBlock(body)) visit(body);
      else read(body as TS.Expression);
    };
    const visit = (node: TS.Node): void => {
      if (ts.isReturnStatement(node))
        return node.expression && read(node.expression);
      if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
    };
    /** What is in a fragment says something if nothing is next to it. */
    const inside = (children: readonly TS.JsxChild[]) => {
      const shown = children.filter((c) =>
        ts.isJsxText(c)
          ? !c.containsOnlyTriviaWhiteSpaces
          : !ts.isJsxExpression(c) || c.expression,
      );
      if (shown.length > 1) return void tags.add(undefined);
      for (const child of shown) {
        if (ts.isJsxText(child)) tags.add(undefined);
        else if (!ts.isJsxExpression(child)) read(child);
        else if (child.dotDotDotToken) tags.add(undefined);
        else read(child.expression!);
      }
    };
    const read = (node: TS.Expression): void => {
      if (
        ts.isParenthesizedExpression(node) ||
        ts.isAsExpression(node) ||
        ts.isSatisfiesExpression(node)
      )
        return read(node.expression);
      if (ts.isConditionalExpression(node)) {
        read(node.whenTrue);
        return read(node.whenFalse);
      }
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
      )
        return read(node.right);
      if (
        node.kind === ts.SyntaxKind.NullKeyword ||
        node.kind === ts.SyntaxKind.FalseKeyword ||
        (ts.isIdentifier(node) && node.text === "undefined")
      )
        return;
      if (ts.isJsxFragment(node)) return inside(node.children);
      const tag = ts.isJsxElement(node)
        ? node.openingElement.tagName
        : ts.isJsxSelfClosingElement(node)
          ? node.tagName
          : undefined;
      if (!tag) return void tags.add(undefined);
      const name = tag.getText();
      if (/^[a-z][a-z0-9]*$/.test(name)) return void tags.add(name);
      const declared = declarationOf(tag);
      if (/^(React\.)?Fragment$/.test(name) && !bodyOf(declared))
        return inside(ts.isJsxElement(node) ? node.children : []);
      follow(declared);
    };
    follow(declarations?.length === 1 ? declarations[0] : undefined);
    return tags.size === 1 ? [...tags][0] : undefined;
  }
  const partsOf = (type: TS.Type) => (type.isUnion() ? type.types : [type]);
  const takes = (type: TS.Type, kind: TS.Type) =>
    checker.isTypeAssignableTo(kind, type);

  const isElementType = (type: TS.Type) =>
    !!type.getProperty("props") && !!type.getProperty("type");
  /**
   * How a value of the type is edited, or nothing if only code can give it. `around` are the
   * objects that it is a part of.
   */
  function fieldOf(
    type: TS.Type,
    around: readonly TS.Type[] = [],
  ): PropField | undefined {
    const now = checker.getNonNullableType(type);
    if (now.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return;
    const parts = partsOf(now);
    if (parts.every((p) => p.getCallSignatures().length)) {
      const returns = parts.some((p) =>
        p
          .getCallSignatures()
          .some((s) => !takes(s.getReturnType(), checker.getVoidType())),
      );
      const signature = checker.typeToString(now).slice(0, 200);
      return {
        kind: "function",
        ...(returns && { returns: true }),
        signature,
      };
    }
    if (parts.every((p) => p.flags & ts.TypeFlags.BooleanLike))
      return { kind: "boolean" };
    if (parts.every((p) => p.isStringLiteral()))
      return {
        kind: "choice",
        options: parts.map((p) => (p as TS.StringLiteralType).value),
      };
    if (takes(now, checker.getStringType())) {
      return parts.some(isElementType)
        ? { kind: "text", slot: true }
        : { kind: "text" };
    }
    if (parts.some(isElementType)) return { kind: "slot" };
    const names = parts.flatMap((p) => (p.isStringLiteral() ? [p.value] : []));
    const numbers = parts.filter((p) => !p.isStringLiteral());
    const keywords = names.length ? { keywords: names } : undefined;
    if (numbers.length && numbers.every((p) => p.isNumberLiteral()))
      return {
        kind: "number",
        signed: true,
        ...keywords,
        allowed: numbers.map((p) => (p as TS.NumberLiteralType).value),
      };
    if (takes(now, checker.getNumberType()))
      return names.length + 1 < parts.length
        ? { kind: "number", signed: true }
        : { kind: "number", signed: true, ...keywords };
    return parts.length === 1
      ? structureOf(now, around)
      : variantsOf(now, around);
  }
  const literalOf = (type: TS.Type) =>
    type.isStringLiteral() || type.isNumberLiteral()
      ? type.value
      : type.flags & ts.TypeFlags.BooleanLiteral
        ? type === checker.getTrueType()
        : undefined;
  /** Several objects with a member whose value tells which of them it is. */
  function variantsOf(
    type: TS.Type,
    around: readonly TS.Type[],
  ): PropField | undefined {
    const parts = partsOf(type);
    if (parts.length > MAX_VARIANTS) return;
    const objects = parts.map((part) => structureOf(part, around));
    // With names of any kind, nothing would tell which one a member belongs to.
    const fits = objects.flatMap((o) =>
      o?.kind === "object" && !o.rest ? [o] : [],
    );
    if (fits.length < parts.length) return;
    /** The values that a member has in each of them, if they are constants. */
    const valuesOf = (name: string) =>
      parts.map((part) => {
        const member = part.getProperty(name);
        if (!member || member.flags & ts.SymbolFlags.Optional) return [];
        const values = partsOf(checker.getTypeOfSymbol(member)).map(literalOf);
        return values.filter((v) => v !== undefined).length === values.length
          ? (values as (string | number | boolean)[])
          : [];
      });
    const by = Object.keys(fits[0].fields).find((name) => {
      const values = valuesOf(name);
      const all = values.flat();
      return (
        values.every((v) => v.length) &&
        new Set(all.map(String)).size === all.length
      );
    });
    if (by === undefined) return;
    const cases = valuesOf(by).flatMap((values, i) =>
      values.map((value): Variant => {
        const { fields, partial } = fits[i];
        return { value, fields, ...(partial && { partial }) };
      }),
    );
    const names = [
      ...new Set(fits.flatMap(({ fields }) => Object.keys(fields))),
    ];
    const fields: Record<string, PropField> = {};
    for (const name of names) {
      const own = fits.flatMap(({ fields }) => fields[name] ?? []);
      const member = joined(own);
      // Only the variants know what it takes.
      if (!member) continue;
      const { required: _, ...rest } = member;
      fields[name] = {
        ...rest,
        ...(own.length === fits.length &&
          own.every((f) => f.required) && { required: true }),
      } as PropField;
    }
    return {
      kind: "object",
      fields,
      ...(cases.every((c) => c.partial) && { partial: true }),
      variants: { by, cases },
    };
  }
  /** One description for the members of several objects that have the same name. */
  function joined(all: readonly PropField[]): PropField | undefined {
    const [first] = all;
    if (all.every((f) => f.kind === "choice"))
      return {
        ...first,
        kind: "choice",
        options: [...new Set(all.flatMap((f) => f.options))],
      } as PropField;
    if (all.every((f) => f.kind === "number" && f.allowed))
      return {
        ...first,
        kind: "number",
        allowed: [
          ...new Set(
            all.flatMap((f) => (f.kind === "number" && f.allowed) || []),
          ),
        ],
      } as PropField;
    const shape = (field: PropField) => {
      const { required: _, description: __, ...rest } = field;
      return JSON.stringify(rest);
    };
    return all.every((f) => shape(f) === shape(first)) ? first : undefined;
  }
  /** An array or an object that a file can hold as a literal. */
  function structureOf(
    type: TS.Type,
    around: readonly TS.Type[],
  ): PropField | undefined {
    if (around.length >= MAX_DEPTH || around.includes(type)) return;
    const inside = [...around, type];
    if (checker.isTupleType(type)) return;
    if (checker.isArrayType(type)) {
      const [of] = checker.getTypeArguments(type as TS.TypeReference);
      const item = of && fieldOf(of, inside);
      return item && item.kind !== "function" && item.kind !== "slot"
        ? { kind: "list", item }
        : undefined;
    }
    if (
      !(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) ||
      type.isClass() ||
      type.getConstructSignatures().length
    )
      return;
    const indexes = checker.getIndexInfosOfType(type);
    const members = checker.getPropertiesOfType(type);
    // Any names, such as in `Record<string, number>`.
    const [any] = indexes;
    const rest =
      any && indexes.length === 1 && any.keyType.flags & ts.TypeFlags.String
        ? fieldOf(any.type, inside)
        : undefined;
    if (any && (!rest || rest.kind === "function" || rest.kind === "slot"))
      return;
    if (rest && !members.length) return { kind: "object", fields: {}, rest };
    if (!members.length || members.length > MAX_MEMBERS) return;
    // Such as a date, or an element of the page.
    const isForeign = (p: TS.Symbol) =>
      !p.declarations?.length ||
      p.declarations.some((d) =>
        program.isSourceFileDefaultLibrary(d.getSourceFile()),
      );
    // The names of `Record<"a" | "b", number>` have no place of their own either.
    const isMapped =
      (type as TS.ObjectType).objectFlags & ts.ObjectFlags.Mapped &&
      members.every((p) => !p.declarations?.length);
    if (!isMapped && members.every((p) => ambient(p) || isForeign(p))) return;
    let partial = false;
    const fields = members.flatMap((p): [string, PropField][] => {
      const required = !(p.flags & ts.SymbolFlags.Optional);
      const field = fieldOf(checker.getTypeOfSymbol(p), inside);
      if (!field) {
        partial ||= required;
        return [];
      }
      partial ||=
        required && (field.kind === "function" || field.kind === "slot");
      const about: PropField = { ...field, ...detailsOf(p, field) };
      return [
        [
          p.name,
          { ...about, ...(required && { required: true }) } as PropField,
        ],
      ];
    });
    if (!fields.length) return;
    return {
      kind: "object",
      fields: Object.fromEntries(fields),
      ...(rest && { rest }),
      ...((partial as boolean) && { partial: true }),
    };
  }
  /** What the comment in front of a property says about it. */
  function detailsOf(prop: TS.Symbol, field: PropField) {
    if (ambient(prop)) return {};
    const words = ts
      .displayPartsToString(prop.getDocumentationComment(checker))
      .trim();
    const tags = new Map(
      prop
        .getJsDocTags(checker)
        .map((t) => [t.name, ts.displayPartsToString(t.text).trim()] as const),
    );
    const number = (...names: string[]) => {
      const text = names.map((n) => tags.get(n)).find((t) => !!t);
      const value = text ? Number.parseFloat(text) : NaN;
      return Number.isFinite(value) ? value : undefined;
    };
    const min = number("min", "minimum");
    const max = number("max", "maximum");
    const limits = {
      ...(min !== undefined && { min }),
      ...(max !== undefined && { max }),
    };
    const given = tags.get("default") ?? tags.get("defaultValue");
    const value = given?.replace(/^`(.*)`$/, "$1").replace(/^'(.*)'$/, '"$1"');
    let known: unknown;
    try {
      known = value && JSON.parse(value);
    } catch {
      // Words, and no value.
    }
    return {
      ...(words && { description: words.slice(0, 400) }),
      ...(tags.has("deprecated") && {
        deprecated: tags.get("deprecated")!.slice(0, 400) || (true as const),
      }),
      ...(field.kind === "number" &&
        Object.keys(limits).length > 0 && { limits }),
      ...(["string", "number", "boolean"].includes(typeof known) && {
        default: known as string | number | boolean,
      }),
    };
  }
  /** Code of a value that the type allows, for what has to be there. */
  function sample(type: TS.Type, name: string, depth = 0): string | undefined {
    const now = checker.getNonNullableType(type);
    const flags = ts.TypeFlags;
    if (now.flags & (flags.Any | flags.Unknown)) return "undefined";
    const field = fieldOf(now);
    if (field?.kind === "text") return JSON.stringify(words(name));
    if (field?.kind === "choice") return JSON.stringify(field.options[0]);
    if (field?.kind === "number")
      return field.allowed
        ? String(field.allowed[0])
        : String(Math.max(0, field.limits?.min ?? 0));
    if (field?.kind === "slot") return "<></>";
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
        .filter((p) => !(p.flags & ts.SymbolFlags.Optional))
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
    .filter((f) => f !== extra && !isInstalled(f));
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
  // What a file without imports of its own does: what most of the app does, or has to do.
  const { Node16, NodeNext } = ts.ModuleResolutionKind;
  const strict = [Node16, NodeNext].some((k) => k === options.moduleResolution);
  const count = (kind: RegExp) => own.filter((s) => kind.test(s)).length;
  const [source, built, bare] = [
    count(/\.tsx?$/),
    count(/\.jsx?$/),
    strict ? 0 : count(/(^|\/)[^./]*$|\.\.?$/),
  ];
  const ending =
    source > Math.max(built, bare)
      ? "source"
      : built > bare || strict
        ? ".js"
        : "";
  const imports: Project["imports"] = {
    ending: ending === "source" ? ".tsx" : ending,
    alias:
      own.filter((s) => !s.startsWith(".")).length >
      own.filter((s) => s.startsWith("../")).length,
  };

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
      symbol.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol;
    const from = slashes(relative(root, file));
    const written = moduleOf({ ...noProject, aliases }, from, specifier);
    let module = written;
    let source = specifier;
    if (written.startsWith("/")) {
      const { resolvedModule } = ts.resolveModuleName(
        specifier,
        file,
        options,
        ts.sys,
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
    const shown =
      name === "default"
        ? [ownName(target), target.name, local, moduleName(module)].find((n) =>
            /^[A-Z]/.test(n ?? ""),
          )
        : name;
    if (!shown || !/^[A-Z]/.test(shown)) return;
    const component = entryOf(target, at, shown, {
      ...{ export: name, module, modules, from: source, setup },
      hidden: known.length > 0,
    });
    if (!component) return;
    components.push(component);
    bySymbol.set(target, [...known, component]);
    return component;
  }
  /** What the types say about a component, unless it is none. */
  function entryOf(
    target: TS.Symbol,
    at: TS.Node,
    shown: string,
    {
      export: name,
      module,
      modules,
      from,
      setup,
      hidden,
    }: Pick<AppComponent, "export" | "modules" | "from" | "hidden"> & {
      module: string;
      setup?: ComponentSetup;
    },
  ): AppComponent | undefined {
    const type = checker.getTypeOfSymbolAtLocation(target, at);
    const props = propsOf(type);
    if (!props) return;
    const fields: Field[] = [];
    const needed: Record<string, string> = {};
    const unknown: string[] = [];
    let children: TS.Symbol | undefined;
    const hiddenProps = [...(setup?.hidden ?? [])];
    const given = givenIn(target);
    for (const prop of checker.getPropertiesOfType(props)) {
      const { name } = prop;
      if (name === "children") children = prop;
      if (["children", "key", "ref"].includes(name)) continue;
      const isInherited = ambient(prop);
      const optional = !!(prop.flags & ts.SymbolFlags.Optional);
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
        fields.push({
          name,
          ...field,
          ...detailsOf(prop, field),
          // The code knows better than a comment.
          ...(given.get(name) !== undefined
            ? { default: given.get(name) }
            : given.has(name) && { coded: true }),
          ...(!optional && { required: true }),
        } as Field);
    }
    for (const [name, value] of Object.entries(setup?.props ?? {}))
      needed[name] = JSON.stringify(value);
    const missing = unknown.filter((n) => !(n in needed));
    const accepted = children && checker.getTypeOfSymbol(children);
    const isAny =
      !!accepted &&
      !!(accepted.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown));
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
    const isNeeded = children && !(children.flags & ts.SymbolFlags.Optional);
    const id = `${module}#${name}`;
    const rootTag = rootOf(target);
    const [declaration] = target.declarations ?? [];
    return {
      id,
      name: shown,
      export: name,
      modules,
      from,
      container: holds === "any",
      text,
      fields,
      ...(rootTag && { root: rootTag }),
      template: template(
        needed,
        text && (holds === "text" || isNeeded)
          ? label.replace(/[<>{}&]/g, "")
          : undefined,
      ),
      ...(setup?.children && { decided: true }),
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
      ...((hidden || setup?.insert === false) && { hidden: true }),
      hiddenProps,
      ...(declaration &&
        nameOf(declaration) &&
        !isInstalled(declaration.getSourceFile().fileName) && {
          declared: keyOf(declaration),
        }),
      ...(missing.length && {
        problem: `${shown} needs ${missing.join(", ")}, which Studio cannot make up. Give it in the \`components\` of nox-studio.config.ts.`,
      }),
      presetLabels: (setup?.presets ?? []).map((p) => p.label),
    };
  }

  for (const path of [extra, ...paths]) {
    const file = program.getSourceFile(path);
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
          symbol && add(symbol, id, path, specifier, name, "", configured[key]);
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
  type Named = (TS.FunctionDeclaration | TS.ClassDeclaration) & {
    name: TS.Identifier;
  };
  /** What a file declares outside of other code under the name of a component. */
  const declaredIn = (file: TS.SourceFile) =>
    file.statements
      .flatMap((s): readonly TS.Node[] =>
        ts.isVariableStatement(s) ? s.declarationList.declarations : [s],
      )
      .filter(
        (d): d is Named | (TS.VariableDeclaration & { name: TS.Identifier }) =>
          (ts.isFunctionDeclaration(d) ||
            ts.isClassDeclaration(d) ||
            ts.isVariableDeclaration(d)) &&
          !!d.name &&
          ts.isIdentifier(d.name) &&
          /^[A-Z]/.test(d.name.text),
      );
  const locals = paths.flatMap((path) => {
    const file = program.getSourceFile(path);
    const module = moduleAt(path);
    return (file ? declaredIn(file) : []).flatMap(({ name }) => {
      const symbol = checker.getSymbolAtLocation(name);
      return (
        (symbol &&
          entryOf(symbol, name, name.text, {
            export: name.text,
            ...{ module, modules: [module], from: module, hidden: true },
          })) ??
        []
      );
    });
  });
  const renders: Record<string, string[]> = {};
  const known = new Set(files);
  for (const path of files) {
    const file = program.getSourceFile(path);
    if (!file || file.isDeclarationFile) continue;
    for (const declared of declaredIn(file)) {
      const found = new Set<string>();
      const follow = (name: TS.Node) => {
        const target = declarationOf(name);
        if (!target || !/^[A-Z]/.test(nameOf(target))) return;
        const { fileName } = target.getSourceFile();
        if (known.has(fileName)) found.add(keyOf(target));
      };
      const visit = (node: TS.Node): void => {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
          follow(node.tagName);
        // `memo(Card)` renders what it is given.
        if (
          ts.isCallExpression(node) &&
          /^(React\.)?(memo|forwardRef)$/.test(node.expression.getText())
        )
          node.arguments.filter(ts.isIdentifier).forEach(follow);
        ts.forEachChild(node, visit);
      };
      visit(declared);
      if (found.size) renders[keyOf(declared)] = [...found];
    }
  }
  /** A value of a type, as JSON. Nothing for what JSON does not have. */
  const sampleOf = (type: TS.Type, name: string, depth = 0): unknown => {
    const text = checker.typeToString(type);
    if (/^(?:React\.)?(?:ReactNode|ReactElement|JSX\.Element)\b/.test(text))
      return sentence(name);
    if (type.isUnion()) {
      const { Undefined, Null, Void } = ts.TypeFlags;
      const some = type.types.filter(
        (t) => !(t.flags & (Undefined | Null | Void)),
      );
      return some.length ? sampleOf(some[0], name, depth) : null;
    }
    if (type.isStringLiteral() || type.isNumberLiteral()) return type.value;
    if (type.flags & ts.TypeFlags.StringLike) return sentence(name);
    if (type.flags & ts.TypeFlags.NumberLike) return 1;
    if (type.flags & ts.TypeFlags.BooleanLike) return text === "true";
    if (type.getCallSignatures().length) return undefined;
    if (checker.isArrayType(type)) {
      const [of] = checker.getTypeArguments(type as TS.TypeReference);
      const one =
        depth < 4 ? sampleOf(of, name.replace(/s$/, ""), depth + 1) : undefined;
      return one === undefined || one === null ? [] : [one];
    }
    const fields = checker.getPropertiesOfType(type);
    // Objects of the language, such as a Date, are nothing that JSON has either.
    if (!(type.flags & ts.TypeFlags.Object) || depth > 4 || fields.length > 40)
      return null;
    if (
      type.symbol?.declarations?.some((d) =>
        /[\\/]lib\.[\w.]+\.d\.ts$/.test(d.getSourceFile().fileName),
      )
    )
      return null;
    return Object.fromEntries(
      fields
        .filter((p) => !(p.flags & ts.SymbolFlags.Optional))
        .map((p) => [
          p.name,
          sampleOf(checker.getTypeOfSymbol(p), p.name, depth + 1),
        ])
        .filter(([, value]) => value !== undefined),
    );
  };
  const exampleOf = (type: TS.Type, name: string) => {
    const sample = sampleOf(type, name);
    return sample === undefined ? { handler: true as const } : { sample };
  };
  const sentence = (name: string) =>
    name
      .replace(/([a-z\d])([A-Z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`)
      .replace(/^./, (first) => first.toUpperCase());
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
        ...exampleOf(checker.getTypeOfSymbol(p), p.name),
      }));
    if (list.length) screenProps[path] = list;
  }
  return {
    found: {
      project: { components, locals, aliases, imports, renders },
      screenProps,
      notices,
    },
    files: [...configs, ...files],
    read: Object.fromEntries(
      files.flatMap((path) => {
        const file = program.getSourceFile(path);
        const from = slashes(relative(root, path));
        return file && !file.isDeclarationFile && !from.startsWith("..")
          ? [[from, revisionOf(file)]]
          : [];
      }),
    ),
  };
}

/** Reads the components of an app once. `LiveApp` follows them. */
export const findComponents = (request: Request): Found =>
  new Scanner(request.root).scan(request).found;
