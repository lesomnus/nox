import { readFile, stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { join, relative } from "node:path";
import type * as TS from "typescript";
import type { Project } from "../../../tooling/catalog";
import type { Route } from "../src/client/place";
import { Homes } from "./component-home";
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
};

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
  const add = (path: string, component?: TS.Node, load?: TS.Node) => {
    const module = loadedIn(load);
    const name = module === undefined ? componentIn(component) : undefined;
    if (name) found.set(path, { path, name });
    // `lazy` of a route wants the parts of a route, and that of React a default export.
    else if (module !== undefined)
      found.set(path, { path, module, from: "Component" });
  };
  /** Takes what one route says, and returns its address for those inside. */
  const take = (
    parts: ReadonlyMap<string, TS.Node | undefined>,
    base: string,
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
        component ? parts.get(component) : child,
        parts.get("lazy"),
      );
    return path;
  };
  const visit = (node: TS.Node, base: string): void => {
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
      const path = take(
        parts,
        base,
        children.find((c) => tagOf(c) !== "Route"),
      );
      for (const child of children) visit(child, path);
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
        const path = take(parts, base);
        const children = parts.get("children");
        if (children) visit(children, path);
        return;
      }
    }
    ts.forEachChild(node, (child) => visit(child, base));
  };
  visit(ast, "");
  return [...found.values()].map((route) => {
    const module = route.name && lazy.get(route.name);
    return module ? { path: route.path, module } : route;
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

/** Every address that the code of the app tells, and the screens that no router names. */
export async function routesOf(
  root: string,
  project: Project,
  screens: readonly string[],
): Promise<Route[]> {
  const homes = new Homes(root, project);
  const routes = new Map<string, Route>();
  for await (const file of codeAround(root, "index.tsx")) {
    if (!/\.[jt]sx?$/.test(file)) continue;
    const { size } = (await stat(file).catch(() => undefined)) ?? {};
    if (size === undefined || size > LARGEST) continue;
    const from = slashes(relative(root, file));
    const source = await readFile(file, "utf8").catch(() => "");
    for (const { path, name, module, from: exported } of await routesIn(
      source,
      from,
    )) {
      const isOwn = () =>
        new RegExp(`\\b(?:function|const|class)\\s+${name}\\b`).test(source);
      const file = module !== undefined && homes.at(from, module);
      const home =
        module !== undefined
          ? file && { path: file, name: exported ?? "default" }
          : ((await homes.of(from, name!)) ??
            (isOwn() ? { path: from, name: name! } : undefined));
      if (home && home.path.endsWith(".tsx") && !routes.has(path))
        routes.set(path, {
          path,
          file: home.path,
          ...(home.name !== "default" && { name: home.name }),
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

/** Reads the addresses again only after a file changed. Every frame asks when it opens a screen. */
export class AppRoutes {
  private known: Promise<Route[]> | undefined;
  constructor(private read: () => Promise<Route[]>) {}
  changed(file: string) {
    if (/\.[jt]sx?$/.test(file)) this.known = undefined;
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
