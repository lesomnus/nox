import ts from "typescript";
import type { SourceComponent } from "../../../../tooling/catalog";
import { isElement, isPair, type Element, type Range } from "./layout";
import { wrapper, type Declaration } from "./scope";

/** What the screen shows: an element, or the place where one can go. */
export type Root = { element: Element } | { nothing: Range };

const bare = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) ? bare(node.expression) : node;

/** The function of a component, also inside `memo` and the like. */
function functionOf(
  node: ts.Expression,
): ts.ArrowFunction | ts.FunctionExpression | undefined {
  const inner = bare(node);
  if (ts.isArrowFunction(inner) || ts.isFunctionExpression(inner)) return inner;
  if (!ts.isCallExpression(inner) || !inner.arguments.length) return;
  return callsWrapper(inner) ? functionOf(inner.arguments[0]) : undefined;
}
function callsWrapper({ expression }: ts.CallExpression) {
  const name = ts.isPropertyAccessExpression(expression)
    ? expression.name.text
    : ts.isIdentifier(expression)
      ? expression.text
      : "";
  return wrapper.test(name);
}

/** The name that is left of `memo(Card)` and the like. */
function wrapped(node: ts.Expression): string | undefined {
  const inner = bare(node);
  if (ts.isIdentifier(inner)) return inner.text;
  const [first] = ts.isCallExpression(inner) ? inner.arguments : [];
  return first && callsWrapper(inner as ts.CallExpression)
    ? wrapped(first)
    : undefined;
}

const has = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) &&
  !!ts.getModifiers(node)?.some((m) => m.kind === kind);

/** The names other files import the declarations of this one by. */
function exportsOf(ast: ts.SourceFile) {
  const found = new Map<string, string[]>();
  const add = (local: string | undefined, name: string) => {
    if (local) found.set(local, [...(found.get(local) ?? []), name]);
  };
  for (const s of ast.statements) {
    if (ts.isExportAssignment(s)) {
      if (!s.isExportEquals) add(wrapped(s.expression), "default");
    } else if (ts.isExportDeclaration(s)) {
      if (s.isTypeOnly || s.moduleSpecifier || !s.exportClause) continue;
      if (!ts.isNamedExports(s.exportClause)) continue;
      for (const { isTypeOnly, propertyName, name } of s.exportClause.elements)
        if (!isTypeOnly) add((propertyName ?? name).text, name.text);
    } else if (has(s, ts.SyntaxKind.ExportKeyword)) {
      const isDefault = has(s, ts.SyntaxKind.DefaultKeyword);
      if (ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s))
        add(s.name?.text, isDefault ? "default" : (s.name?.text ?? ""));
      else if (ts.isVariableStatement(s))
        for (const { name } of s.declarationList.declarations)
          if (ts.isIdentifier(name)) add(name.text, name.text);
    }
  }
  return found;
}

/** The declarations that are components. */
export function componentsOf(
  ast: ts.SourceFile,
  declarations: readonly Declaration[],
): SourceComponent[] {
  const exported = exportsOf(ast);
  return declarations.flatMap(({ node, name, at, end, scope }) => {
    const isComponent =
      /^[A-Z]/.test(name) &&
      (!ts.isVariableDeclaration(node) ||
        (!!node.initializer && !!functionOf(node.initializer)));
    if (!isComponent) return [];
    const top = scope.start === 0 && scope.end === ast.end;
    const exports = top ? exported.get(name) : undefined;
    return {
      name,
      line: ast.getLineAndCharacterOfPosition(at).line + 1,
      ...{ start: at, end },
      ...(top && { top }),
      ...(exports && { exports }),
    };
  });
}

/** The component that the file exports by default. */
function screenOf(ast: ts.SourceFile) {
  const isDefault = (node: ts.Node) =>
    ts.canHaveModifiers(node) &&
    !!ts
      .getModifiers(node)
      ?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
  let name: string | undefined;
  for (const s of ast.statements) {
    if (ts.isFunctionDeclaration(s) && isDefault(s)) return s;
    if (!ts.isExportAssignment(s) || s.isExportEquals) continue;
    const { expression } = s;
    if (!ts.isIdentifier(expression)) return functionOf(expression);
    name = expression.text;
  }
  if (name === undefined) return;
  for (const s of ast.statements) {
    if (ts.isFunctionDeclaration(s) && s.name?.text === name) return s;
    if (!ts.isVariableStatement(s)) continue;
    for (const { name: local, initializer } of s.declarationList.declarations)
      if (ts.isIdentifier(local) && local.text === name)
        return initializer && functionOf(initializer);
  }
}

/** What the component returns at its end. Earlier returns are for special cases. */
export function rootOf(ast: ts.SourceFile): Root | undefined {
  const body = screenOf(ast)?.body;
  if (!body) return;
  let shown: ts.Expression | undefined;
  if (!ts.isBlock(body)) shown = body;
  else
    for (const statement of body.statements)
      if (ts.isReturnStatement(statement)) shown = statement.expression;
  if (!shown) return;
  const node = bare(shown);
  if (isElement(node)) return { element: node };
  const isNothing =
    node.kind === ts.SyntaxKind.NullKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword ||
    (ts.isIdentifier(node) && node.text === "undefined");
  return isNothing
    ? { nothing: { start: node.getStart(ast), end: node.end } }
    : undefined;
}

/** An element with nothing between its tags. */
export const isBlankElement = (node: Element) =>
  !isPair(node) ||
  node.children.every((child) => ts.isJsxText(child) && !child.text.trim());
