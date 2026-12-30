import type * as TS from "typescript";

type Typescript = typeof TS;
export type Plain = string | number | boolean;
/** What a name means where it is used, such as a constant of the file, if that is a plain value. */
type Known = (
  name: TS.Identifier | TS.PropertyAccessExpression,
) => Plain | undefined;

/** An expression without what only TypeScript reads. */
function plain(ts: Typescript, node: TS.Expression): TS.Expression {
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
  )
    node = node.expression;
  return node;
}
// A lone surrogate cannot be stored in a UTF-8 file.
const text = (value: string) =>
  /\p{Surrogate}/u.test(value) ? undefined : value;
const number = (value: number) =>
  // There is no use in telling 0 and -0 apart.
  Number.isFinite(value) ? value + 0 : undefined;

/**
 * The value of an expression that is the same every time. `defaults.rs` has the same rules. `ts` is
 * the TypeScript that the nodes come from, which can be the one of the app.
 */
export function constant(
  ts: Typescript,
  expression: TS.Expression,
  known: Known,
): Plain | undefined {
  const it = plain(ts, expression);
  const of = (node: TS.Expression) => constant(ts, node, known);
  const { SyntaxKind: kind } = ts;
  if (it.kind === kind.TrueKeyword) return true;
  if (it.kind === kind.FalseKeyword) return false;
  if (ts.isNumericLiteral(it)) return number(Number(it.text));
  if (ts.isStringLiteral(it) || ts.isNoSubstitutionTemplateLiteral(it))
    return text(it.text);
  if (ts.isIdentifier(it)) return known(it);
  if (ts.isPropertyAccessExpression(it))
    return ts.isIdentifier(it.expression) && !it.questionDotToken
      ? known(it)
      : undefined;
  if (ts.isTemplateExpression(it)) {
    let all = it.head.text;
    for (const { expression, literal } of it.templateSpans) {
      const value = of(expression);
      if (typeof value !== "string") return;
      all += value + literal.text;
    }
    return text(all);
  }
  if (ts.isPrefixUnaryExpression(it)) {
    const value = of(it.operand);
    if (it.operator === kind.MinusToken && typeof value === "number")
      return number(-value);
    if (it.operator === kind.ExclamationToken && typeof value === "boolean")
      return !value;
    return;
  }
  if (!ts.isBinaryExpression(it)) return;
  const [a, b] = [of(it.left), of(it.right)];
  const by = it.operatorToken.kind;
  if (typeof a === "string" && typeof b === "string")
    return by === kind.PlusToken ? a + b : undefined;
  if (typeof a !== "number" || typeof b !== "number") return;
  switch (by) {
    case kind.PlusToken:
      return number(a + b);
    case kind.MinusToken:
      return number(a - b);
    case kind.AsteriskToken:
      return number(a * b);
    case kind.SlashToken:
      return number(a / b);
    case kind.PercentToken:
      return number(a % b);
  }
}

const nameOf = (ts: Typescript, name: TS.Node) =>
  ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined;

/** The members of an object that nothing can change: `{ … } as const`. */
export function frozen(ts: Typescript, node: TS.Expression) {
  while (ts.isSatisfiesExpression(node)) node = node.expression;
  if (!ts.isAsExpression(node) || !ts.isConstTypeReference(node.type)) return;
  const object = plain(ts, node.expression);
  if (!ts.isObjectLiteralExpression(object)) return;
  const members = new Map<string, TS.Expression>();
  for (const member of object.properties) {
    if (ts.isShorthandPropertyAssignment(member)) {
      members.set(member.name.text, member.name);
      continue;
    }
    // Anything spread into it can have the same names.
    if (!ts.isPropertyAssignment(member)) return;
    const name = nameOf(ts, member.name);
    if (name === undefined) return;
    members.set(name, member.initializer);
  }
  return members;
}

/** The constants at the top of a file. Each one can only use those above it. */
export function constantsOf(ts: Typescript, file: TS.SourceFile) {
  const found = new Map<string, Plain>();
  const known: Known = (it) => found.get(it.getText(file));
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    const { flags, declarations } = statement.declarationList;
    if ((flags & ts.NodeFlags.BlockScoped) !== ts.NodeFlags.Const) continue;
    for (const { name, initializer } of declarations) {
      if (!ts.isIdentifier(name) || !initializer) continue;
      const members = frozen(ts, initializer);
      for (const [key, node] of members ?? []) {
        const value = constant(ts, node, known);
        if (value !== undefined) found.set(`${name.text}.${key}`, value);
      }
      const value = members ? undefined : constant(ts, initializer, known);
      if (value !== undefined) found.set(name.text, value);
    }
  }
  return found;
}

/** The names that a pattern declares. */
function declared(ts: Typescript, name: TS.BindingName, names: Set<string>) {
  if (ts.isIdentifier(name)) return void names.add(name.text);
  for (const element of name.elements)
    if (!ts.isOmittedExpression(element)) declared(ts, element.name, names);
}

/** How often a function declares each name, in all of its scopes. */
function namesIn(ts: Typescript, nodes: readonly TS.Node[]) {
  const names = new Map<string, number>();
  const visit = (node: TS.Node) => {
    if (
      (ts.isVariableDeclaration(node) ||
        ts.isParameter(node) ||
        ts.isBindingElement(node) ||
        ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isClassLike(node) ||
        ts.isTypeParameterDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isEnumDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name)
    )
      names.set(node.name.text, (names.get(node.name.text) ?? 0) + 1);
    ts.forEachChild(node, visit);
  };
  nodes.forEach(visit);
  return names;
}

const isNothing = (ts: Typescript, value: TS.Expression) =>
  value.kind === ts.SyntaxKind.NullKeyword ||
  (ts.isIdentifier(value) && value.text === "undefined");

/**
 * What a component gives its props if nobody passes them, from its first parameter, from where its
 * body takes the props apart, and from `props.name ?? value`. Undefined for one that only running
 * the code tells.
 */
export function defaultsIn(
  ts: Typescript,
  { parameters, body }: TS.FunctionLikeDeclaration,
  known: Known,
) {
  const found = new Map<string, Plain | undefined>();
  // What has the props, or the rest of them.
  const holders = new Set<string>();
  const own = new Set<string>();
  // The names of the props without a default there.
  const locals = new Map<string, string>();
  const read = (pattern: TS.ObjectBindingPattern) => {
    const outside: Known = (it) =>
      own.has(ts.isIdentifier(it) ? it.text : it.expression.getText())
        ? undefined
        : known(it);
    for (const element of pattern.elements) {
      const { propertyName, name, initializer, dotDotDotToken } = element;
      if (dotDotDotToken) {
        if (ts.isIdentifier(name)) holders.add(name.text);
        continue;
      }
      const key = nameOf(ts, propertyName ?? name);
      if (key === undefined) continue;
      const value = initializer && plain(ts, initializer);
      if (!value || isNothing(ts, value)) {
        if (ts.isIdentifier(name)) locals.set(name.text, key);
        continue;
      }
      found.set(key, constant(ts, value, outside));
    }
  };
  for (const { name } of parameters) declared(ts, name, own);
  const first = parameters[0]?.name;
  if (!first) return found;
  if (ts.isObjectBindingPattern(first)) read(first);
  else if (ts.isIdentifier(first)) holders.add(first.text);
  if (!body) return found;
  const statements = ts.isBlock(body) ? body.statements : [];
  for (const s of statements)
    if (ts.isVariableStatement(s))
      for (const { name } of s.declarationList.declarations)
        declared(ts, name, own);
    else if (ts.isFunctionDeclaration(s) && s.name) own.add(s.name.text);
  for (const s of statements) {
    if (!ts.isVariableStatement(s)) continue;
    for (const { name, initializer } of s.declarationList.declarations) {
      const from = initializer && plain(ts, initializer);
      if (
        from &&
        ts.isIdentifier(from) &&
        holders.has(from.text) &&
        ts.isObjectBindingPattern(name)
      )
        read(name);
    }
  }
  const names = namesIn(ts, [...parameters, body]);
  // Another one inside of a callback can have the same name.
  const isOnce = (name: string) => names.get(name) === 1;
  const anywhere: Known = (it) =>
    names.has(ts.isIdentifier(it) ? it.text : it.expression.getText())
      ? undefined
      : known(it);
  const propOf = (node: TS.Expression) => {
    const it = plain(ts, node);
    if (ts.isIdentifier(it))
      return isOnce(it.text) ? locals.get(it.text) : undefined;
    if (!ts.isPropertyAccessExpression(it) || !ts.isIdentifier(it.name)) return;
    const from = plain(ts, it.expression);
    return ts.isIdentifier(from) && holders.has(from.text) && isOnce(from.text)
      ? it.name.text
      : undefined;
  };
  const instead = new Map<string, Plain | undefined>();
  const visit = (node: TS.Node) => {
    ts.forEachChild(node, visit);
    if (!ts.isBinaryExpression(node)) return;
    const isNullish =
      node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken;
    if (!isNullish && node.operatorToken.kind !== ts.SyntaxKind.BarBarToken)
      return;
    const name = propOf(node.left);
    if (name === undefined || found.has(name)) return;
    if (isNothing(ts, plain(ts, node.right))) return;
    const value = constant(ts, node.right, anywhere);
    // `disabled || busy` asks for either of them.
    if (value === undefined && !isNullish) return;
    const isOther = instead.has(name) && instead.get(name) !== value;
    instead.set(name, isOther ? undefined : value);
  };
  visit(body);
  return new Map([...found, ...instead]);
}
