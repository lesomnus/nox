import ts from "typescript";
import { afterOnLine, newlineOf, startsLine, type Change } from "./layout";
import { isLabel } from "./scope";
import type { Style } from "./style";

/** The names in braces, one per line. */
const spread = (
  source: string,
  names: readonly string[],
  { comma, deeper }: Style,
) => {
  const newline = newlineOf(source);
  const unit = deeper("", source);
  return `{${names.map((name) => newline + unit + name).join(",")}${comma}${newline}}`;
};
const joined = (names: readonly string[], { pad }: Style) =>
  `{${pad}${names.join(", ")}${pad}}`;

/** The text in front of an import and behind it on the same lines. */
const around = (source: string, node: ts.Node) => ({
  head: source.slice(
    source.lastIndexOf("\n", node.getStart()) + 1,
    node.getStart(),
  ),
  tail: afterOnLine(source, node.end).replace(/\r$/, ""),
});

/** Adds names to an import, on lines of their own if one line has no room for them. */
export function extendImport(
  source: string,
  imports: ts.NamedImports,
  names: readonly string[],
  style: Style,
): Change {
  const { elements } = imports;
  const last = elements.at(-1)!;
  // Repeat the spacing in front of the last name so that one name per line stays that way.
  const space = /\s*$/.exec(source.slice(0, last.getStart()))![0];
  const line = /\r?\n[^\n]*$/.exec(space)?.[0];
  const separator = line ?? (elements.length > 1 ? space : " ");
  const text = names.map((name) => "," + separator + name).join("");
  const added = { start: last.end, end: last.end, text };
  const start = imports.getStart();
  const list = source.slice(start + 1, imports.end - 1);
  if (list.includes("\n") || /\/[*/]/.test(list)) return added;
  const { head, tail } = around(source, imports);
  const old = style.columns(head + source.slice(start, imports.end) + tail);
  if (old > style.width || old + style.columns(text) <= style.width)
    return added;
  const all = [...elements.map((e) => e.getText()), ...names];
  return { start, end: imports.end, text: spread(source, all, style) };
}

/** Where the comments at the top end that are not about the first statement. */
function topOf(source: string) {
  let at = source.startsWith("\ufeff") ? 1 : 0;
  for (;;) {
    const comment =
      /^\s*(?:\/\/[^\n]*|\/\*(?:(?!\*\/)[^])*\*\/|#![^\n]*)[ \t\r]*\n[ \t\r]*\n/.exec(
        source.slice(at),
      );
    if (!comment) return at;
    at += comment[0].length;
  }
}

/** Whether the statements of a file end with a semicolon. */
export function hasSemicolons(ast: ts.SourceFile, { semi }: Style) {
  const last = ast.statements.filter(ts.isImportDeclaration).at(-1);
  if (last) return last.getText(ast).endsWith(";");
  return semi ?? /;[ \t]*\r?(\n|$)/.test(ast.text);
}

const isOwn = (module: string) => /^(?:[./~#]|@\/)/.test(module);
const isReact = (module: string) => /^react(?:[-/]|$)/.test(module);
/** Whether the line above is a comment for the next one, which stays with it. */
const isBound = (source: string, at: number) => {
  const lines = source.slice(0, at).split("\n");
  if (lines.at(-1) === "") lines.pop();
  const line = lines.at(-1)?.trim() ?? "";
  return (
    (line.startsWith("//") && line.includes("@")) || line.includes("-next-line")
  );
};
/**
 * The import that a new one goes after, or in front of. The files of the app
 * go to the end. Packages stay together above them, in the order of their names if the others are
 * in it. `imports.rs` has the same rules.
 */
function placeOf(
  module: string,
  all: readonly string[],
): { at: number; before?: true } {
  if (isOwn(module)) return { at: all.length - 1 };
  // React above everything is no part of the order.
  const other = all.findIndex((m) => !isReact(m));
  const top = other < 0 ? all.length : other;
  const packages = all.flatMap((m, i) => (isOwn(m) ? [] : [i]));
  if (!packages.length) return { at: 0, before: true };
  if (module === "react" && (top || packages.length < 2))
    return { at: 0, before: true };
  const others = packages.slice(top);
  const isSorted = others.every((at, i) => !i || all[others[i - 1]] <= all[at]);
  const next = others.find((at) => all[at] > module);
  return isSorted && next !== undefined
    ? { at: next, before: true }
    : { at: packages.at(-1)! };
}

/** An import of its own, for a file without one that could take the names. A text is the default. */
export function createImport(
  ast: ts.SourceFile,
  module: string,
  names: readonly string[] | string,
  style: Style,
): Change {
  const source = ast.text;
  const newline = newlineOf(source);
  const imports = ast.statements.filter(ts.isImportDeclaration);
  const last = imports.at(-1);
  let directive: ts.Statement | undefined;
  let first = true;
  for (const s of ast.statements) {
    first &&= ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression);
    if (first) directive = s;
  }
  const like = last
    ? last.moduleSpecifier.getText(ast)
    : (directive?.getText(ast) ?? style.quoted(""));
  const quote = like.startsWith("'") ? "'" : '"';
  const ends = hasSemicolons(ast, style);
  const line = (list: string) =>
    `import ${list} from ${quote}${module}${quote}${ends ? ";" : ""}`;
  const short = line(typeof names === "string" ? names : joined(names, style));
  const code =
    typeof names !== "string" &&
    style.columns(short) > style.width &&
    names.length > 1
      ? line(spread(source, names, style))
      : short;
  const modules = imports.map(({ moduleSpecifier: m }) =>
    ts.isStringLiteral(m) ? m.text : "",
  );
  const { at: near, before } = placeOf(module, modules);
  const next = imports[near]?.getStart(ast);
  if (before && next !== undefined && !isBound(source, next))
    return { start: next, end: next, text: code + newline };
  const above = imports[near] ?? directive;
  if (!above) {
    const at = topOf(source);
    return { start: at, end: at, text: code + newline + newline };
  }
  const gap = last ? newline : newline + newline;
  const rest = afterOnLine(source, above.end).replace(/\r$/, "");
  const free = /^[ \t]*(\/\/.*)?$/.test(rest);
  const at = above.end + (free ? rest.length : 0);
  return {
    start: at,
    end: at,
    text: gap + code + (free ? "" : newline),
  };
}

/** The import of types that a file next to this one has. */
export function importTypes(
  ast: ts.SourceFile,
  module: string,
  names: readonly string[],
  style: Style,
) {
  const last = ast.statements.filter(ts.isImportDeclaration).at(-1);
  const own = last?.moduleSpecifier.getText(ast) ?? style.quoted("");
  const line = (list: string) =>
    `import type ${list} from ${own[0]}${module}${own[0]}${hasSemicolons(ast, style) ? ";" : ""}`;
  const short = line(joined(names, style));
  return style.columns(short) > style.width && names.length > 1
    ? line(spread(ast.text, names, style))
    : short;
}

/** Every name that the code outside of the imports uses. */
export function usedNames(ast: ts.SourceFile) {
  const used = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isExportSpecifier(node)) {
      if (!node.parent.parent.moduleSpecifier)
        used.add((node.propertyName ?? node.name).text);
      return;
    }
    if (ts.isIdentifier(node) && !isLabel(node)) used.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return used;
}

/** An import with only the names that something needs, or nothing without one of them. */
export function carryImport(
  { text }: ts.SourceFile,
  declaration: ts.ImportDeclaration,
  needs: (name: string) => boolean,
  style: Style,
  /** What the new file calls a module. */
  called: (module: string) => string,
) {
  const { importClause, moduleSpecifier, attributes, end } = declaration;
  if (!importClause) return;
  const { name, namedBindings: all, isTypeOnly } = importClause;
  const parts: string[] = [];
  if (name && needs(name.text)) parts.push(name.text);
  if (all && ts.isNamespaceImport(all) && needs(all.name.text))
    parts.push(`* as ${all.name.text}`);
  const names =
    all && ts.isNamedImports(all)
      ? all.elements.filter((e) => needs(e.name.text)).map((e) => e.getText())
      : [];
  if (!parts.length && !names.length) return;
  const own = moduleSpecifier.getText();
  const module = own[0] + called(own.slice(1, -1)) + own[0];
  const line = (list?: string) =>
    `import ${isTypeOnly ? "type " : ""}${[...parts, ...(list ? [list] : [])].join(", ")} from ${module}${
      attributes ? text.slice(moduleSpecifier.end, attributes.end) : ""
    }${text[end - 1] === ";" ? ";" : ""}`;
  if (!names.length) return line();
  const short = line(joined(names, style));
  return style.columns(short) > style.width && names.length > 1
    ? line(spread(text, names, style))
    : short;
}

/** Every name that the imports of a file bring. */
export const importedNames = (ast: ts.SourceFile) =>
  ast.statements.flatMap((s) => {
    if (!ts.isImportDeclaration(s) || !s.importClause) return [];
    const { name, namedBindings: all } = s.importClause;
    return [
      ...(name ? [name.text] : []),
      ...(!all
        ? []
        : ts.isNamespaceImport(all)
          ? [all.name.text]
          : all.elements.map((e) => e.name.text)),
    ];
  });

/** Takes any name out of the imports of a file. */
export function removeName(
  ast: ts.SourceFile,
  name: string,
  style: Style,
): Change | undefined {
  for (const s of ast.statements) {
    if (!ts.isImportDeclaration(s) || !s.importClause) continue;
    const { name: own, namedBindings: all } = s.importClause;
    if (all && ts.isNamedImports(all)) {
      const specifier = all.elements.find((e) => e.name.text === name);
      if (specifier) return removeImport(ast.text, specifier, style);
    }
    const isSpace =
      !!all && ts.isNamespaceImport(all) && all.name.text === name;
    if (own?.text !== name && !isSpace) continue;
    if (!own || !all) return removeDeclaration(ast.text, s);
    return own.text === name
      ? { start: own.getStart(ast), end: all.getStart(ast), text: "" }
      : { start: own.end, end: all.end, text: "" };
  }
}

/** Takes a whole import away with its line. */
function removeDeclaration(source: string, declaration: ts.Node): Change {
  const at = declaration.getStart();
  const rest = afterOnLine(source, declaration.end);
  if (!startsLine(source, at) || rest.trim())
    return { start: at, end: declaration.end, text: "" };
  let end = Math.min(source.length, declaration.end + rest.length + 1);
  // Without anything above it, the empty lines after it would be the first of the file.
  if (!source.slice(0, at).trim())
    end += /^(?:[ \t]*\r?\n)*/.exec(source.slice(end))![0].length;
  return { start: at, end, text: "" };
}

/** Takes a name out of an import, and the import with its last name. */
export function removeImport(
  source: string,
  specifier: ts.ImportSpecifier,
  style: Style,
): Change {
  const list = specifier.parent;
  const { elements } = list;
  const clause = list.parent;
  const start = list.getStart();
  if (elements.length === 1) {
    if (clause.name) return { start: clause.name.end, end: list.end, text: "" };
    return removeDeclaration(source, clause.parent);
  }
  const names = elements.map((e) => e.getText());
  const index = elements.indexOf(specifier);
  const { head, tail } = around(source, list);
  const fits = (names: readonly string[]) =>
    style.columns(head + joined(names, style) + tail) <= style.width;
  const left = names.filter((_, i) => i !== index);
  // One name per line, because one line had no room for them.
  if (
    source.slice(start, list.end) === spread(source, names, style) &&
    !fits(names) &&
    fits(left)
  )
    return { start, end: list.end, text: joined(left, style) };
  return index + 1 < elements.length
    ? {
        start: specifier.getStart(),
        end: elements[index + 1].getStart(),
        text: "",
      }
    : { start: elements[index - 1].end, end: specifier.end, text: "" };
}
