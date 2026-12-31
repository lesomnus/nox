import { readFile, stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { join, posix, relative } from "node:path";
import type * as TS from "typescript";
import type { Project } from "../../../tooling/catalog";
import type { Parent, Route } from "../src/client/place";
import { Homes, STARTS, type Home } from "./component-home";
import { slashes } from "./components";
import { codeAround } from "./style-uses";

/** An address of the app and what its router shows there. */
export type RouteUse = {
  path: string;
  /** What the file calls the component. */
  name?: string;
  /** The module that a function loads. */
  module?: string;
  /** The name that a route of React Router takes from the module, instead of the default export. */
  from?: string;
  /** What is around it there. */
  parents?: readonly Around[];
};
type Around = { name: string; holds?: true };

const LARGEST = 1_000_000;
const ROUTER =
  /\b(?:react-router(?:-dom)?|wouter|@tanstack\/react-router)\b|<Route\b/;
const joined = (base: string, path: string) =>
  path.startsWith("/")
    ? path
    : `${base.replace(/\/?\*?$/, "")}/${path}`.replace(/(?<=.)\/$/, "");
const isName = (name: string) => /^[A-Z][\w$]*$/.test(name);

/** The routes that a file gives to a router of React, as elements or as objects. */
export async function routesIn(
  source: string,
  file: string,
): Promise<RouteUse[]> {
  if (!ROUTER.test(source)) return [];
  const { default: ts } = await import("typescript");
  const ast = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    false,
    file.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.TSX,
  );
  const bare = (node: TS.Node | undefined): TS.Node | undefined =>
    node &&
    (ts.isJsxExpression(node) ||
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node))
      ? bare(node.expression)
      : node;
  const textOf = (node: TS.Node | undefined) => {
    const value = bare(node);
    return value && ts.isStringLiteralLike(value) ? value.text : undefined;
  };
  /** The module of `() => import("./orders")`. */
  const loadedIn = (node: TS.Node | undefined): string | undefined =>
    node &&
    (ts.isCallExpression(node) &&
    node.expression.kind === ts.SyntaxKind.ImportKeyword
      ? textOf(node.arguments[0])
      : ts.forEachChild(node, loadedIn));
  /**
   * The components of an element, the outermost first. One with properties is not for Studio, which
   * cannot know them.
   */
  const chainOf = (given: TS.Node | undefined): Around[] => {
    const node = bare(given);
    if (!node) return [];
    if (ts.isIdentifier(node))
      return isName(node.text) ? [{ name: node.text }] : [];
    const isWhole = ts.isJsxElement(node);
    const children =
      isWhole || ts.isJsxFragment(node)
        ? node.children.filter((c) => !ts.isJsxText(c) || c.text.trim())
        : [];
    const inside = children.length === 1 ? chainOf(children[0]) : [];
    if (!isWhole && !ts.isJsxSelfClosingElement(node)) return inside;
    const { tagName, attributes } = isWhole ? node.openingElement : node;
    if (
      !ts.isIdentifier(tagName) ||
      !isName(tagName.text) ||
      tagName.text === "Outlet" ||
      attributes.properties.length ||
      children.length > 1
    )
      return inside;
    const holds = children.length === 1;
    return [{ name: tagName.text, ...(holds && { holds }) }, ...inside];
  };
  /** The innermost component of an element, since a guard or a layout is around a screen. */
  const componentIn = (given: TS.Node | undefined): string | undefined => {
    const node = bare(given);
    if (!node) return;
    if (ts.isIdentifier(node)) return isName(node.text) ? node.text : undefined;
    const isWhole = ts.isJsxElement(node);
    if (isWhole || ts.isJsxFragment(node))
      for (const child of node.children) {
        const found = ts.isJsxText(child) ? undefined : componentIn(child);
        if (found) return found;
      }
    if (!isWhole && !ts.isJsxSelfClosingElement(node)) return;
    const { tagName } = isWhole ? node.openingElement : node;
    return ts.isIdentifier(tagName) && isName(tagName.text)
      ? tagName.text
      : undefined;
  };
  const tagOf = (node: TS.Node) => {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    return (ts.isJsxOpeningElement(opening) ||
      ts.isJsxSelfClosingElement(opening)) &&
      ts.isIdentifier(opening.tagName)
      ? opening.tagName.text
      : undefined;
  };

  const lazy = new Map<string, string>();
  // The last one counts, because an index is inside of the layout with the same address.
  const found = new Map<string, RouteUse>();
  const add = (
    path: string,
    around: readonly Around[],
    component?: TS.Node,
    load?: TS.Node,
  ) => {
    const module = loadedIn(load);
    const name = module === undefined ? componentIn(component) : undefined;
    const parents = [
      ...around,
      ...chainOf(component).filter((c) => c.holds && c.name !== name),
    ];
    const more = parents.length ? { parents } : {};
    if (name) found.set(path, { path, name, ...more });
    // `lazy` of a route wants the parts of a route, and that of React a default export.
    else if (module !== undefined)
      found.set(path, { path, module, from: "Component", ...more });
  };
  /** Takes what one route says, and returns its address for those inside. */
  const take = (
    parts: ReadonlyMap<string, TS.Node | undefined>,
    base: string,
    around: readonly Around[],
    child?: TS.Node,
  ) => {
    const own = textOf(parts.get("path"));
    const path = own === undefined ? base : joined(base, own);
    const component = ["element", "Component", "component"].find((name) =>
      parts.has(name),
    );
    // An address that code puts together is not known.
    if (own !== undefined || (parts.has("index") && !parts.has("path")))
      add(
        path || "/",
        around,
        component ? parts.get(component) : child,
        parts.get("lazy"),
      );
    const layout = chainOf(component ? parts.get(component) : undefined);
    return { path, around: [...around, ...layout] };
  };
  const visit = (
    node: TS.Node,
    base: string,
    around: readonly Around[] = [],
  ): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const call = node.initializer;
      const module =
        call && ts.isCallExpression(call) && isName(node.name.text)
          ? loadedIn(call)
          : undefined;
      if (module !== undefined) lazy.set(node.name.text, module);
    }
    if (tagOf(node) === "Route") {
      const isWhole = ts.isJsxElement(node);
      const { attributes } = isWhole
        ? node.openingElement
        : (node as TS.JsxSelfClosingElement);
      const parts = new Map(
        attributes.properties.flatMap((a) =>
          ts.isJsxAttribute(a) && ts.isIdentifier(a.name)
            ? [[a.name.text, a.initializer] as const]
            : [],
        ),
      );
      const children = isWhole
        ? node.children.filter((c) => !ts.isJsxText(c))
        : [];
      const inside = take(
        parts,
        base,
        around,
        children.find((c) => tagOf(c) !== "Route"),
      );
      for (const child of children) visit(child, inside.path, inside.around);
      return;
    }
    if (ts.isObjectLiteralExpression(node)) {
      const parts = new Map(
        node.properties.flatMap((p) =>
          ts.isPropertyAssignment(p) &&
          (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))
            ? [[p.name.text, p.initializer] as const]
            : [],
        ),
      );
      const shows = ["element", "Component", "component", "lazy", "children"];
      if (shows.some((name) => parts.has(name))) {
        const inside = take(parts, base, around);
        const children = parts.get("children");
        if (children) visit(children, inside.path, inside.around);
        return;
      }
    }
    ts.forEachChild(node, (child) => visit(child, base, around));
  };
  visit(ast, "");
  return [...found.values()].map((route) => {
    const module = route.name && lazy.get(route.name);
    if (!module) return route;
    const { path, parents } = route;
    return { path, module, ...(parents && { parents }) };
  });
}

const FOLDERS = /^(?:app|pages|routes|screens|views)$/;
/** The address that a screen would have by the name of its file. */
export function guessedPath(file: string) {
  const parts = file.replace(/\.tsx$/, "").split("/");
  const at = parts.map((part) => FOLDERS.test(part)).lastIndexOf(true);
  const own = (
    at < 0 || at === parts.length - 1 ? parts.slice(-1) : parts.slice(at + 1)
  )
    // Groups of Next.js are in no address.
    .filter((part) => !/^\(.*\)$/.test(part))
    .map((part) =>
      part
        .replace(/(?<=.)(?:Page|Screen|View|Route)$/, "")
        .replace(/^\[(?:\.{3})?(\w+)\]$/, ":$1")
        .replace(/(?<=[a-z\d])(?=[A-Z])/g, "-")
        .replace(/^[^:].*/, (name) => name.toLowerCase()),
    );
  if (/^(?:index|home|main|app|page|screen|route)$/.test(own.at(-1) ?? ""))
    own.pop();
  return `/${own.join("/")}`;
}

const declares = (source: string, name: string) =>
  new RegExp(`\\b(?:function|const|class)\\s+${name}\\b`).test(source);
const keyOf = ({ path, name }: Home) => `${path}#${name}`;
/** The components of the app that the setup of Studio imports, also through files next to it. */
async function namedBy(homes: Homes, setup: string) {
  const found = new Set<string>();
  const folder = posix.dirname(setup);
  const files = [setup];
  for (const file of files)
    for (const { name, home, from } of await homes.imports(file)) {
      if (home) found.add(keyOf(home));
      const next = homes.at(file, from);
      if (name && next && !files.includes(next) && folder !== ".")
        if (posix.dirname(next) === folder) files.push(next);
    }
  return found;
}

/** Every address that the code of the app tells, and the screens that no router names. */
export async function routesOf(
  root: string,
  project: Project,
  screens: readonly string[],
  /** What the setup of Studio puts around a page itself is left to it. */
  setup?: string,
): Promise<Route[]> {
  const homes = new Homes(root, project);
  const taken = setup ? await namedBy(homes, setup) : new Set<string>();
  const parentsIn = async (
    from: string,
    source: string,
    around: readonly Around[] = [],
  ) => {
    const found = await Promise.all(
      around.map(async ({ name, holds }): Promise<Parent[]> => {
        const home = await homes.of(from, name);
        const more = holds && { holds };
        if (home)
          return taken.has(keyOf(home))
            ? []
            : [{ file: home.path, name: home.name, ...more }];
        // It is run a second time for this, which must not start the app.
        return declares(source, name) && !STARTS.test(source)
          ? [{ file: from, name, own: true, ...more }]
          : [];
      }),
    );
    const parents = found.flat();
    return parents.length ? { parents } : {};
  };
  const routes = new Map<string, Route>();
  for await (const file of codeAround(root, "index.tsx")) {
    if (!/\.[jt]sx?$/.test(file)) continue;
    const { size } = (await stat(file).catch(() => undefined)) ?? {};
    if (size === undefined || size > LARGEST) continue;
    const from = slashes(relative(root, file));
    const source = await readFile(file, "utf8").catch(() => "");
    for (const route of await routesIn(source, from)) {
      const { path, name, module, from: exported } = route;
      const file = module !== undefined && homes.at(from, module);
      const home =
        module !== undefined
          ? file && { path: file, name: exported ?? "default" }
          : ((await homes.of(from, name!)) ??
            (declares(source, name!)
              ? { path: from, name: name! }
              : undefined));
      if (home && home.path.endsWith(".tsx") && !routes.has(path))
        routes.set(path, {
          path,
          file: home.path,
          ...(home.name !== "default" && { name: home.name }),
          ...(await parentsIn(from, source, route.parents)),
        });
    }
  }
  const known = new Set([...routes.values()].map((route) => route.file));
  for (const file of screens) {
    const path = guessedPath(file);
    if (!known.has(file) && !routes.has(path))
      routes.set(path, { path, file, guessed: true });
  }
  return [...routes.values()];
}

/**
 * The files that the app shows in one document, because its router or what starts it leads to them.
 * There are none without a router.
 */
export async function filesOfApp(
  root: string,
  project: Project,
  routes: readonly Route[],
): Promise<ReadonlySet<string>> {
  const pages = routes.filter((r) => !r.guessed);
  if (!pages.length) return new Set();
  const homes = new Homes(root, project);
  const starts: string[] = [];
  for await (const file of codeAround(root, "index.tsx")) {
    const path = slashes(relative(root, file));
    if (await homes.starts(path)) starts.push(path);
  }
  return homes.reachedFrom([
    ...starts,
    ...pages.flatMap((r) => [r.file, ...(r.parents ?? []).map((p) => p.file)]),
  ]);
}

/** Reads the addresses again only after a file changed. Every frame asks when it opens a screen. */
export class AppRoutes {
  private known: Promise<Route[]> | undefined;
  private files: Promise<ReadonlySet<string>> | undefined;
  constructor(
    private read: () => Promise<Route[]>,
    private reached: (routes: readonly Route[]) => Promise<ReadonlySet<string>>,
  ) {}
  changed(file: string) {
    if (/\.[jt]sx?$/.test(file)) this.known = this.files = undefined;
  }
  /** Whether the app has a file in the same document as its pages. */
  async has(path: string) {
    this.files ??= this.now().then((routes) => this.reached(routes));
    return (await this.files.catch(() => undefined))?.has(path) ?? false;
  }
  now() {
    this.known ??= this.read().catch((e) => {
      this.known = undefined;
      throw e;
    });
    return this.known;
  }
}

/** Answers with the addresses of the app. */
export async function handleRoutes(res: ServerResponse, all: AppRoutes) {
  const routes = await all.now();
  res
    .writeHead(200, {
      "content-type": "application/json",
      "cache-control": "no-store",
    })
    .end(JSON.stringify(routes));
}
