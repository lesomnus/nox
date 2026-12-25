import ts from "typescript";
import {
  available,
  components,
  containers,
  holdsText,
  type ComponentName,
} from "../../../../tooling/catalog";
import { EditError } from "./error";
import { applyChanges, isElement, type Change, type Element } from "./layout";
import { illFormed, valid } from "./value";

/** Bounds that keep a pasted snippet from exhausting the stack of a parser. */
const LENGTH = 64 * 1024;
const TAGS = 400;

/** The value of an expression that never changes, or undefined. */
export function expressionLiteral(expr: ts.Expression | undefined) {
  if (!expr) return;
  if (ts.isNumericLiteral(expr)) return Number(expr.text);
  if (
    ts.isPrefixUnaryExpression(expr) &&
    expr.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(expr.operand)
  )
    return -Number(expr.operand.text);
  if (expr.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (expr.kind === ts.SyntaxKind.FalseKeyword) return false;
  return stringLiteral(expr);
}
export function stringLiteral(node: ts.Node | undefined) {
  return node && ts.isStringLiteral(node) && !illFormed.test(node.text)
    ? node.text
    : undefined;
}
const entity = /&(#\d+|#[xX][\da-fA-F]+|[A-Za-z][A-Za-z\d]*);/;
export function attributeLiteral({ initializer: init }: ts.JsxAttribute) {
  if (!init) return true;
  // Entities are decoded at runtime, so the raw text is not the value.
  if (ts.isStringLiteral(init))
    return entity.test(init.text) ? undefined : init.text;
  return ts.isJsxExpression(init)
    ? expressionLiteral(init.expression)
    : undefined;
}

const invalid = () =>
  new EditError(
    "invalid_snippet",
    "Only Nox components with fixed properties can be pasted.",
  );

export type Snippet = {
  /** The outermost components in order. */
  roots: ComponentName[];
  /** Every component once, in the order it first appears. */
  names: ComponentName[];
  /** The text with this file's name for each component, indented for its place. */
  print(
    tags: ReadonlyMap<ComponentName, string>,
    indent: string,
    newline: string,
  ): string;
};

/**
 * Elements copied from any screen. Components go by their catalog names, and nothing but literal
 * values the catalog allows gets through, so pasting never brings code into the file.
 */
export function readSnippet(given: string): Snippet {
  const text = given.trim();
  if (
    given.length > LENGTH ||
    illFormed.test(given) ||
    text.split("<").length - 1 > TAGS
  )
    throw invalid();
  const prefix = "(<>";
  const ast = ts.createSourceFile(
    "snippet.tsx",
    `${prefix}${text}</>)`,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const [statement, ...rest] = ast.statements;
  const outer =
    statement &&
    ts.isExpressionStatement(statement) &&
    ts.isParenthesizedExpression(statement.expression)
      ? statement.expression.expression
      : undefined;
  if (
    (ast as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics
      .length ||
    rest.length ||
    !outer ||
    !ts.isJsxFragment(outer)
  )
    throw invalid();

  const names = new Set<ComponentName>();
  const tags: { start: number; end: number; name: ComponentName }[] = [];
  const verbatim: { start: number; end: number }[] = [];
  const at = (node: ts.Node) => ({
    start: node.getStart(ast) - prefix.length,
    end: node.end - prefix.length,
  });
  function check(node: Element): ComponentName {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const { tagName, attributes, typeArguments } = opening;
    if (!ts.isIdentifier(tagName) || typeArguments) throw invalid();
    const name = tagName.text as ComponentName;
    if (!Object.hasOwn(components, name)) throw invalid();
    names.add(name);
    tags.push({ ...at(tagName), name });
    const seen = new Set<string>();
    for (const attr of attributes.properties) {
      if (!ts.isJsxAttribute(attr)) throw invalid();
      const key = attr.name.getText(ast);
      const spec = Object.hasOwn(components[name].props, key)
        ? components[name].props[key]
        : undefined;
      if (!spec || seen.has(key)) throw invalid();
      seen.add(key);
      if (!valid({ ...spec, name: key }, attributeLiteral(attr)))
        throw invalid();
      const value =
        attr.initializer && ts.isJsxExpression(attr.initializer)
          ? attr.initializer.expression
          : attr.initializer;
      if (value && ts.isStringLiteral(value)) verbatim.push(at(value));
    }
    if (!ts.isJsxElement(node)) return name;
    for (const child of node.children) {
      if (isElement(child)) {
        const inner = check(child);
        if (!containers.includes(name) || !available(name).includes(inner))
          throw invalid();
      } else if (ts.isJsxText(child)) {
        if (child.text.trim() && !holdsText(name)) throw invalid();
      } else {
        const value = ts.isJsxExpression(child)
          ? expressionLiteral(child.expression)
          : undefined;
        if (value === undefined || typeof value === "boolean") throw invalid();
        if (!holdsText(name)) throw invalid();
        const { expression } = child as ts.JsxExpression;
        if (ts.isStringLiteral(expression!)) verbatim.push(at(expression));
      }
    }
    tags.push({ ...at(node.closingElement.tagName), name });
    return name;
  }
  const roots = outer.children.flatMap((child) => {
    if (isElement(child)) return [check(child)];
    if (ts.isJsxText(child) && !child.text.trim()) return [];
    throw invalid();
  });
  if (!roots.length) throw invalid();

  return {
    roots,
    names: [...names],
    print(local, indent, newline) {
      const changes: Change[] = tags.map(({ start, end, name }) => ({
        start,
        end,
        text: local.get(name)!,
      }));
      const breaks: { start: number; line: number; blanks: number }[] = [];
      for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) {
        if (verbatim.some((r) => r.start <= i && i < r.end)) continue;
        breaks.push({
          start: text[i - 1] === "\r" ? i - 1 : i,
          line: i + 1,
          blanks: /^[ \t]*/.exec(text.slice(i + 1))![0].length,
        });
      }
      const isBlank = (line: number) => {
        const end = text.indexOf("\n", line);
        return !text.slice(line, end < 0 ? text.length : end).trim();
      };
      // What the whole snippet was indented by where it comes from.
      const base = Math.min(
        ...breaks.filter((b) => !isBlank(b.line)).map((b) => b.blanks),
      );
      for (const { start, line, blanks } of breaks) {
        const empty = isBlank(line);
        changes.push({
          start,
          end: line + (empty ? blanks : base),
          text: newline + (empty ? "" : indent),
        });
      }
      return applyChanges(text, changes).source;
    },
  };
}
