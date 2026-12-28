import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import type * as TS from "typescript";

/** What surrounds the screens in the app itself. */
export type Entry = {
  /** The module that `index.html` runs, from the root of the project. */
  file: string;
  /** Style sheets that it imports for their effect, as it names them. */
  styles: string[];
  /** Components around the app, the outermost first, and the modules that they come from. */
  wrappers: { name: string; from?: string }[];
};

const STYLE = /\.(css|less|s[ac]ss|styl|pcss)$/;
/** They change nothing about what is inside. */
const PLAIN = /^((React\.)?(StrictMode|Fragment|Suspense|Profiler))$/;

/** The first module of a document. */
export function moduleOfPage(html: string) {
  const page = html.replace(/<!--[\s\S]*?-->/g, "");
  for (const [tag] of page.matchAll(/<script\b[^>]*>/gi)) {
    const valueOf = (name: string) =>
      new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1];
    const src = valueOf("src");
    if (valueOf("type") === "module" && src && !/^([a-z]+:|\/\/)/i.test(src))
      return src.replace(/[?#].*$/, "");
  }
}

/** Reads what is written out in an entry. Anything that code decides is left out, not guessed. */
export function readEntry(ts: typeof TS, code: string, file: string): Entry {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const styles: string[] = [];
  const modules = new Map<string, string>();
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier)
    )
      continue;
    const { text } = statement.moduleSpecifier;
    const { importClause: clause } = statement;
    if (!clause) {
      if (STYLE.test(text)) styles.push(text);
      continue;
    }
    if (clause.name) modules.set(clause.name.text, text);
    const names = clause.namedBindings;
    if (names && ts.isNamespaceImport(names))
      modules.set(names.name.text, text);
    else
      for (const { name } of names?.elements ?? [])
        modules.set(name.text, text);
  }

  const bare = (node: TS.Expression): TS.Expression =>
    ts.isParenthesizedExpression(node) ? bare(node.expression) : node;
  const isElement = (node: TS.Node) =>
    ts.isJsxElement(node) ||
    ts.isJsxFragment(node) ||
    ts.isJsxSelfClosingElement(node);
  let shown: TS.Expression | undefined;
  const visit = (node: TS.Node) => {
    if (shown) return;
    if (ts.isCallExpression(node)) {
      const { expression: callee } = node;
      const name = ts.isPropertyAccessExpression(callee)
        ? callee.name.text
        : ts.isIdentifier(callee)
          ? callee.text
          : "";
      if (name === "render" || name === "hydrateRoot")
        shown = node.arguments.map(bare).find(isElement);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  const wrappers: Entry["wrappers"] = [];
  // Whatever holds nothing is the app.
  while (shown && (ts.isJsxElement(shown) || ts.isJsxFragment(shown))) {
    const inside: TS.JsxChild[] = shown.children.filter(
      (child) => !(ts.isJsxText(child) && !child.text.trim()),
    );
    if (!inside.length) break;
    if (ts.isJsxElement(shown)) {
      const name = shown.openingElement.tagName.getText(source);
      const from = modules.get(name.split(".")[0]);
      if (!PLAIN.test(name)) wrappers.push({ name, ...(from && { from }) });
    }
    const [only] = inside;
    shown =
      inside.length === 1 && isElement(only)
        ? (only as TS.JsxElement)
        : undefined;
  }
  return { file, styles, wrappers };
}

/** The entry of an app, or undefined if it has none that Vite would run. */
export async function entryOf(
  /** Where the app has its `index.html`. */
  app: string,
  root: string,
): Promise<Entry | undefined> {
  const html = await readFile(join(app, "index.html"), "utf8").catch(() => "");
  const src = moduleOfPage(html);
  if (!src) return;
  const file = resolve(app, src.replace(/^\/+/, ""));
  if (!existsSync(file)) return;
  const { default: ts } = await import("typescript");
  const code = await readFile(file, "utf8");
  const slashed = (path: string) => path.split(sep).join("/");
  const entry = readEntry(ts, code, slashed(relative(root, file)));
  // A path from the root of the app is one from another directory in Studio.
  const near = (path: string) => {
    if (!path.startsWith("/")) return path;
    const to = slashed(relative(dirname(file), join(app, path)));
    return to.startsWith(".") ? to : `./${to}`;
  };
  return {
    ...entry,
    styles: entry.styles.map(near),
    wrappers: entry.wrappers.map(({ name, from }) => ({
      name,
      ...(from && { from: near(from) }),
    })),
  };
}

/** The setup that has the style sheets of an entry. The components are for the person to decide. */
export function setupFor(
  { file, styles, wrappers }: Entry,
  /** Where it goes, from the same root. */
  path: string,
) {
  const from = (specifier: string) => {
    if (!specifier.startsWith(".")) return specifier;
    const target = posix.join(dirname(file), specifier);
    const near = posix.relative(posix.dirname(path), target);
    return near.startsWith(".") ? near : `./${near}`;
  };
  const name = posix.basename(file);
  const list = wrappers.map(
    (w) => `  //   <${w.name}>${w.from ? ` from "${from(w.from)}"` : ""}`,
  );
  const body = wrappers.length
    ? [
        `  // ${name} has this around the app. If the screens need it, add it here, with example`,
        "  // data instead of a real session:",
        ...list,
        "  wrapper: ({ children }) => <>{children}</>,",
        "",
      ].join("\n")
    : "";
  return [
    `import { defineSetup } from "@lesomnus/nox-studio";`,
    ...styles.map((s) => `import ${JSON.stringify(from(s))};`),
    "",
    `// What every screen has around it in Studio.`,
    `export default defineSetup({${body && `\n${body}`}});`,
    "",
  ].join("\n");
}
