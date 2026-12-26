import ts from "typescript";
import { readType, wideOf, word, type Param, type Type } from "./types";

/** What the source says about a value, before the names it depends on are known. */
export type Value =
  | { is: "type"; type: Type }
  /** A constant with a type of its own, such as `"sm"`, or one of several. */
  | { is: "literal"; of: string[] }
  | { is: "object"; members: [name: string, value: Value][] }
  | { is: "list"; items: Value[] }
  /** Elements. */
  | { is: "node" }
  | { is: "setter"; of: Value }
  | {
      is: "function";
      at: number;
      params: Param[];
      result: Value;
      isAsync: boolean;
    }
  | { is: "unknown" }
  | { is: "name"; name: string; at: number }
  | { is: "member"; of: Value; name: string; filled: boolean }
  /** What is left of an object without some of its members. */
  | { is: "rest"; of: Value; without: string[] }
  | { is: "op"; op: Op; of: Value[] };
/**
 * `wide` is what a variable has room for that starts with a value, and `unit` what a function
 * returns. `method …` is a call on the first value.
 */
export type Op =
  | "item"
  | "wide"
  | "unit"
  | "number"
  | "plus"
  | "either"
  | "or"
  | "else"
  | "and"
  | "sure"
  | "maybe"
  | "call"
  | "new"
  | `method ${string}`;

export const unknown: Value = { is: "unknown" };
export const plain = (text: string): Value => ({
  is: "type",
  type: word(text),
});
export const op = (op: Op, ...of: Value[]): Value => ({ is: "op", op, of });
export const typed = (type: Type): Value => ({ is: "type", type });

/** The name of a function that a call is about. */
export function called(node: ts.Expression) {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name))
    return node.name.text;
}
export const isFunction = (
  node: ts.Node | undefined,
): node is ts.ArrowFunction | ts.FunctionExpression =>
  !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

/** The type of a literal, which can be one itself. */
export function literalOf(node: ts.Expression): Value | undefined {
  const number =
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken
      ? node.operand
      : node;
  return ts.isNumericLiteral(number) ||
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword
    ? { is: "literal", of: [node.getText()] }
    : undefined;
}

const sign = ts.SyntaxKind;
const comparisons = new Set([
  sign.LessThanToken,
  sign.LessThanEqualsToken,
  sign.GreaterThanToken,
  sign.GreaterThanEqualsToken,
  sign.EqualsEqualsToken,
  sign.EqualsEqualsEqualsToken,
  sign.ExclamationEqualsToken,
  sign.ExclamationEqualsEqualsToken,
  sign.InKeyword,
  sign.InstanceOfKeyword,
]);
const arithmetic = new Set([
  sign.MinusToken,
  sign.AsteriskToken,
  sign.SlashToken,
  sign.PercentToken,
  sign.AsteriskAsteriskToken,
  sign.AmpersandToken,
  sign.BarToken,
  sign.CaretToken,
  sign.LessThanLessThanToken,
  sign.GreaterThanGreaterThanToken,
  sign.GreaterThanGreaterThanGreaterThanToken,
]);

/** What a function gives back. */
function resultOf(node: ts.FunctionLikeDeclaration, ast: ts.SourceFile): Value {
  const { body, type } = node;
  if (type)
    return ts.isTypePredicateNode(type) ? unknown : typed(readType(type, ast));
  if (!body) return unknown;
  if (!ts.isBlock(body)) return op("unit", valueOf(body, ast));
  const returned: ts.Expression[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression)
      returned.push(node.expression);
    ts.forEachChild(node, visit);
  };
  visit(body);
  if (!returned.length) return plain("void");
  const last = body.statements.at(-1)!;
  return returned.length === 1 &&
    ts.isReturnStatement(last) &&
    last.expression === returned[0]
    ? op("unit", valueOf(returned[0], ast))
    : unknown;
}
/** A function whose parameters all say what they are, or nothing the source tells. */
export function functionOf(
  node: ts.FunctionLikeDeclaration,
  ast: ts.SourceFile,
): Value {
  const params = node.parameters.map(
    ({ name, type, initializer, questionToken, dotDotDotToken }) => {
      const value = initializer && literalOf(initializer);
      const own = type
        ? readType(type, ast)
        : value?.is === "literal"
          ? word(wideOf(value.of[0])!)
          : undefined;
      if (!ts.isIdentifier(name) || name.text === "this" || !own) return;
      const before = dotDotDotToken ? "..." : "";
      const after = questionToken || initializer ? "?" : "";
      return { name: before + name.text + after, type: own };
    },
  );
  if (
    node.typeParameters ||
    node.asteriskToken ||
    !node.body ||
    params.some((p) => !p)
  )
    return unknown;
  return {
    ...{ is: "function", at: node.getStart(ast), params: params as Param[] },
    result: resultOf(node, ast),
    // The type that is written has the promise already.
    isAsync:
      !node.type && !!node.modifiers?.some((m) => m.kind === sign.AsyncKeyword),
  };
}

/** What the source says about the value of some code. */
export function valueOf(node: ts.Expression, ast: ts.SourceFile): Value {
  const read = (node: ts.Expression) => valueOf(node, ast);
  const found = literalOf(node);
  if (found) return found;
  if (ts.isParenthesizedExpression(node)) return read(node.expression);
  if (ts.isTemplateExpression(node)) return plain("string");
  if (node.kind === sign.NullKeyword) return plain("null");
  if (
    ts.isJsxElement(node) ||
    ts.isJsxSelfClosingElement(node) ||
    ts.isJsxFragment(node)
  )
    return { is: "node" };
  if (ts.isIdentifier(node))
    return { is: "name", name: node.text, at: node.getStart(ast) };
  if (isFunction(node)) return functionOf(node, ast);
  if (ts.isNonNullExpression(node)) return op("sure", read(node.expression));
  if (ts.isAsExpression(node)) {
    const { type } = node;
    const isConst =
      ts.isTypeReferenceNode(type) && type.getText(ast) === "const";
    if (!isConst) return typed(readType(type, ast));
    const value = literalOf(node.expression);
    return value?.is === "literal" ? plain(value.of[0]) : unknown;
  }
  if (ts.isArrayLiteralExpression(node))
    return {
      is: "list",
      items: node.elements.map((e) =>
        ts.isSpreadElement(e) || ts.isOmittedExpression(e)
          ? unknown
          : op("wide", read(e)),
      ),
    };
  if (ts.isObjectLiteralExpression(node)) {
    const members = node.properties.map(
      (member): [string, Value] | undefined => {
        const { name } = member;
        if (!name || !ts.isIdentifier(name)) return;
        if (ts.isPropertyAssignment(member))
          return [name.text, op("wide", read(member.initializer))];
        if (ts.isShorthandPropertyAssignment(member))
          return [name.text, op("wide", read(name))];
      },
    );
    return members.length && members.every((m) => !!m)
      ? { is: "object", members }
      : unknown;
  }
  if (ts.isPropertyAccessExpression(node)) {
    if (!ts.isIdentifier(node.name)) return unknown;
    const of = read(node.expression);
    const member = (of: Value): Value => ({
      ...{ is: "member", of, name: node.name.text, filled: false },
    });
    return node.questionDotToken
      ? op("maybe", of, member(op("sure", of)))
      : member(of);
  }
  if (ts.isPrefixUnaryExpression(node)) {
    const { operator, operand } = node;
    if (operator === sign.ExclamationToken) return plain("boolean");
    if (operator === sign.PlusToken) return plain("number");
    return operator === sign.MinusToken || operator === sign.TildeToken
      ? op("number", read(operand))
      : unknown;
  }
  if (ts.isBinaryExpression(node)) {
    const { kind } = node.operatorToken;
    if (comparisons.has(kind)) return plain("boolean");
    const both = [read(node.left), read(node.right)];
    if (arithmetic.has(kind)) return op("number", ...both);
    if (kind === sign.PlusToken) return op("plus", ...both);
    if (kind === sign.BarBarToken) return op("or", ...both);
    if (kind === sign.QuestionQuestionToken) return op("else", ...both);
    if (kind === sign.AmpersandAmpersandToken) return op("and", ...both);
    return unknown;
  }
  if (ts.isConditionalExpression(node))
    return op("either", read(node.whenTrue), read(node.whenFalse));
  if (ts.isNewExpression(node))
    return node.typeArguments ? unknown : op("new", read(node.expression));
  if (ts.isCallExpression(node)) return callOf(node, ast);
  return unknown;
}

function callOf(node: ts.CallExpression, ast: ts.SourceFile): Value {
  const read = (node: ts.Expression) => valueOf(node, ast);
  const { expression: callee, arguments: args } = node;
  const name = called(callee);
  const [first] = args;
  if (node.typeArguments || node.questionDotToken || !name) return unknown;
  if (name === "useId") return plain("string");
  if (name === "useCallback" && isFunction(first)) return read(first);
  if (name === "useMemo" && isFunction(first)) return op("call", read(first));
  if (/^use($|[A-Z])/.test(name)) return unknown;
  if (ts.isIdentifier(callee)) return op("call", read(callee));
  if (!ts.isPropertyAccessExpression(callee)) return unknown;
  const of = read(callee.expression);
  // What a callback gives back, whose parameters need no types.
  const isPlain =
    isFunction(first) &&
    !first.modifiers &&
    !first.asteriskToken &&
    !first.typeParameters;
  const given = isPlain ? resultOf(first, ast) : unknown;
  const method = (of: Value) => op(`method ${name}`, of, given);
  return callee.questionDotToken
    ? op("maybe", of, method(op("sure", of)))
    : method(of);
}

const words = (text: string) => new Set(text.split(" "));
/** What functions of the language give back, whatever they get. */
export const globals: Record<string, string> = {
  String: "string",
  Number: "number",
  parseInt: "number",
  parseFloat: "number",
  Boolean: "boolean",
  isNaN: "boolean",
  isFinite: "boolean",
};
const stringMethods: Record<string, ReadonlySet<string>> = {
  string: words(
    "charAt concat normalize padEnd padStart repeat replace replaceAll slice " +
      "substring toLocaleLowerCase toLocaleUpperCase toLowerCase toString toUpperCase trim " +
      "trimEnd trimStart",
  ),
  number: words("charCodeAt indexOf lastIndexOf localeCompare search"),
  boolean: words("endsWith includes startsWith"),
};
const numberMethods = words(
  "toExponential toFixed toLocaleString toPrecision toString",
);
const listMethods: Record<string, ReadonlySet<string>> = {
  string: words("join toLocaleString toString"),
  number: words("findIndex findLastIndex indexOf lastIndexOf"),
  boolean: words("every includes some"),
};
const dateMethods: Record<string, ReadonlySet<string>> = {
  string: words(
    "toDateString toISOString toLocaleDateString toLocaleString toLocaleTimeString toString " +
      "toTimeString toUTCString",
  ),
  number: words(
    "getDate getDay getFullYear getHours getMilliseconds getMinutes getMonth getSeconds getTime " +
      "getTimezoneOffset valueOf",
  ),
};
/** The methods of a list that give back one like it. */
export const listAgain = words("reverse slice sort toReversed toSorted");

/** What a method of a text, a number, a list or a date gives back. */
export function methodOf(
  kind: "string" | "number" | "list" | "date",
  name: string,
) {
  if (kind === "number") return numberMethods.has(name) ? "string" : undefined;
  const all =
    kind === "string"
      ? stringMethods
      : kind === "list"
        ? listMethods
        : dateMethods;
  return Object.keys(all).find((result) => all[result].has(name));
}
