import ts from "typescript";
import { isElement, isPair, type Element, type Range } from "./layout";
import { wrapper } from "./scope";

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
  const { expression } = inner;
  const name = ts.isPropertyAccessExpression(expression)
    ? expression.name.text
    : ts.isIdentifier(expression)
      ? expression.text
      : "";
  return wrapper.test(name) ? functionOf(inner.arguments[0]) : undefined;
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
