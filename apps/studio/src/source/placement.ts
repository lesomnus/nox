import ts from "typescript";
import type { Placement } from "../../../../tooling/catalog";
import { isElement } from "./layout";

/** Methods that call what they get for every item. */
const repeats = ["map", "flatMap", "forEach", "from", "reduce"];

function calleeOf(call: ts.CallExpression) {
  const { expression } = call;
  if (ts.isPropertyAccessExpression(expression))
    return { name: expression.name.text, at: expression.name };
  return {
    name: ts.isIdentifier(expression) ? expression.text : "",
    at: expression,
  };
}

export const isCondition = (node: ts.Node) =>
  ts.isConditionalExpression(node) ||
  ts.isIfStatement(node) ||
  ts.isSwitchStatement(node) ||
  (ts.isBinaryExpression(node) &&
    [
      ts.SyntaxKind.AmpersandAmpersandToken,
      ts.SyntaxKind.BarBarToken,
      ts.SyntaxKind.QuestionQuestionToken,
    ].includes(node.operatorToken.kind));
const isLoop = (node: ts.Node) =>
  ts.isForStatement(node) ||
  ts.isForInStatement(node) ||
  ts.isForOfStatement(node) ||
  ts.isWhileStatement(node) ||
  ts.isDoStatement(node);

const lineOf = (node: ts.Node) => {
  const file = node.getSourceFile();
  return file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
};
const at = (by: Placement["by"], text: string, line: number): Placement => ({
  by,
  reason: `${text} (line ${line})`,
  line,
});

function called(call: ts.CallExpression): Placement {
  const { name, at: where } = calleeOf(call);
  if (repeats.includes(name))
    return at("repeat", `Repeated by .${name}`, lineOf(where));
  return at(
    "call",
    name ? `Passed to ${name}()` : "Passed to a call",
    lineOf(where),
  );
}
/** The closest call around a node, which may render it more than once. */
export function callAround(node: ts.Node): Placement | undefined {
  for (let p = node.parent; p; p = p.parent)
    if (ts.isCallExpression(p)) return called(p);
}

/** What decides that an element appears where it does, unless it is a plain child. */
export function placementOf(node: ts.Node): Placement | undefined {
  if (isElement(node.parent)) return;
  for (let p = node.parent; p; p = p.parent) {
    if (isCondition(p)) return at("condition", "Inside a condition", lineOf(p));
    if (isLoop(p)) return at("loop", "Repeated by a loop", lineOf(p));
    if (ts.isCallExpression(p)) return called(p);
    if (ts.isJsxAttribute(p))
      return { by: "prop", reason: "Passed as a prop", line: lineOf(p) };
    if (ts.isJsxExpression(p) && !ts.isJsxAttribute(p.parent))
      return at("expression", "Inside an expression", lineOf(p));
    if (ts.isFunctionLike(p) || ts.isClassStaticBlockDeclaration(p)) {
      let outer = p.parent;
      while (ts.isParenthesizedExpression(outer)) outer = outer.parent;
      // A callback or a render prop.
      if (ts.isCallExpression(outer) || ts.isJsxExpression(outer)) continue;
      return at("root", "The outermost layer of its component", lineOf(node));
    }
    if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name))
      return at("variable", `Stored in ${p.name.text}`, lineOf(p));
  }
  return at("expression", "Inside an expression", lineOf(node));
}
