import ts from "typescript";
import { EditError } from "./error";
import type { Range } from "./layout";
import { isLabel } from "./scope";
import {
  flatType,
  isNullable,
  isTall,
  readMembers,
  readType,
  sourcesOf,
  sure,
  union,
  wideOf,
  word,
  type Member,
  type Type,
} from "./types";
import {
  called,
  functionOf,
  globals,
  isFunction,
  listAgain,
  methodOf,
  op,
  plain,
  typed,
  unknown,
  valueOf,
  type Value,
} from "./values";

/** How a name gets its value, which decides about how to give it a type. */
type Origin = "constant" | "state" | "type" | "other";
type Binding = {
  name: string;
  at: number;
  scope: Range;
  value: Value;
  origin: Origin;
  /** Its module and the name it has there, if it is imported. */
  module?: string;
  imported?: string;
};
type Reference = {
  name: string;
  at: number;
  /** All that braces between tags have. */
  alone: boolean;
  /** Nothing looks at what a call of it gives back. */
  quiet: boolean;
  /** A call with one value that is no function. */
  simple: boolean;
  /** The name with the members that code looks at, such as `user.name`. */
  path: string[];
  /** All of that is what braces between tags have. */
  shown: boolean;
  tag: boolean;
};
/** Code that finds out more about a value than its type says. */
type Test = {
  range: Range;
  /** Where the result matters. */
  reach: Range;
  /** Even for a text or a number. */
  equal: boolean;
};
/** What a test at a place found out for sure. */
type Fact = {
  /** The name that the path starts with. */
  name: string;
  at: number;
  /** How many parts of the path it is about. */
  length: number;
  reach: Range;
  /** What the value is not: neither `null` nor `undefined`, or only one of them. */
  not: "nothing" | "null" | "undefined";
};
/** The value of a property such as `onClick`. */
type Handler = Range & {
  name: string;
  /** The element as it is written. */
  tag: string;
  html: boolean;
  /** Parameters without a type, which the element gives them. */
  untyped: boolean;
  isFunction: boolean;
  value: Value;
};

/** One that a new component gets, and its value where it is used. */
export type Prop = {
  name: string;
  type: Type;
  optional: boolean;
  value: string;
};
export type Needs = {
  props: Prop[];
  /** Code that stays with the use of the component, with the prop that has it. */
  moved: { range: Range; name: string }[];
  /** The local names of the imports. */
  imports: Set<string>;
  /** The types of the file that a component in another one needs. */
  types: Set<string>;
};

const refused = (reason: string) => new EditError("needs_scope", reason);
const tied = (name: string) =>
  refused(
    `${name} belongs to the component around it. Select less, or change it in the source.`,
  );
const declared = (name: string) =>
  refused(
    `${name} is declared in this file, which the new file cannot use. Create the component in this file instead.`,
  );
const changing = (name: string) =>
  refused(
    `The code around the selection changes ${name}, and a property could not follow. Select less, or make it a state in the source.`,
  );
const checked = (name: string) =>
  refused(
    `The code around the selection checks what ${name} is, and a property would not know the result. Select the check as well, or select less.`,
  );
const inner = (name: string, what: string) =>
  refused(
    `${name} is a ${what} that only the code around the selection has. Move it to the top of the file first, or select less.`,
  );
const kept = (name: string) =>
  refused(
    `React keeps the name ${name} for itself, so no property can have it. Give it another name in the source, or select less.`,
  );
const tall = (name: string) =>
  refused(
    `The type of ${name} takes several lines. Give it a name at the top of the file, or select less.`,
  );
const untyped = ({ name, origin }: Binding) =>
  refused(
    origin === "constant"
      ? `Studio cannot work out the type of ${name}. Give it one in the source, e.g. const ${name}: number = …, or select less.`
      : origin === "state"
        ? `Studio cannot work out the type of ${name}. Give its state one in the source, e.g. useState<number>(…), or select less.`
        : `Studio cannot work out the type of ${name}. Write its type in the source, or select less.`,
  );

const NOX = "@lesomnus/nox";
/** Components of Nox whose handlers have a type that depends on their other properties. */
const generic = new Set([
  "ActivityHeatmap",
  "CardStack",
  "DatePicker",
  "Form",
  "SearchChoiceDialog",
  "SearchChoiceList",
  "Section",
  "SplitLayout",
  "TableColumnFilter",
  "TableColumnFilterDialog",
  "ValueMenu",
]);

const nameIn = (key: ts.PropertyName | undefined) =>
  key && (ts.isIdentifier(key) || ts.isStringLiteral(key))
    ? key.text
    : undefined;
const equalities = new Set([
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.InKeyword,
  ts.SyntaxKind.InstanceOfKeyword,
]);
const logical = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
]);

const inside = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) ? inside(node.expression) : node;
/** The name that a chain such as `user?.name` starts with, and all of its parts. */
function chainOf(
  node: ts.Expression,
): { root: ts.Identifier; length: number } | undefined {
  const code = inside(node);
  if (ts.isIdentifier(code)) return { root: code, length: 1 };
  if (!ts.isPropertyAccessExpression(code)) return;
  const of = chainOf(code.expression);
  return of && { root: of.root, length: of.length + 1 };
}
/** What is certain if a condition holds, or if it does not. */
function factsOf(node: ts.Expression, holds: boolean): Omit<Fact, "reach">[] {
  const code = inside(node);
  const about = (node: ts.Expression, not: Fact["not"], all: boolean) => {
    const chain = chainOf(node);
    if (!chain) return [];
    const { root, length } = chain;
    const at = root.getStart();
    // Something can only have a member if it is there.
    return Array.from({ length }, (_, i) => ({
      name: root.text,
      at,
      length: i + 1,
      not: i + 1 < length ? ("nothing" as const) : not,
    })).slice(all ? 0 : -1);
  };
  if (holds && chainOf(code)) return about(code, "nothing", true);
  if (
    ts.isPrefixUnaryExpression(code) &&
    code.operator === ts.SyntaxKind.ExclamationToken
  )
    return factsOf(code.operand, !holds);
  if (!ts.isBinaryExpression(code)) return [];
  const { left, right } = code;
  const { kind } = code.operatorToken;
  const both = holds
    ? ts.SyntaxKind.AmpersandAmpersandToken
    : ts.SyntaxKind.BarBarToken;
  if (kind === both) return [...factsOf(left, holds), ...factsOf(right, holds)];
  const loose = holds
    ? ts.SyntaxKind.ExclamationEqualsToken
    : ts.SyntaxKind.EqualsEqualsToken;
  const strict = holds
    ? ts.SyntaxKind.ExclamationEqualsEqualsToken
    : ts.SyntaxKind.EqualsEqualsEqualsToken;
  const other = inside(right);
  const nothing =
    other.kind === ts.SyntaxKind.NullKeyword
      ? "null"
      : ts.isIdentifier(other) && other.text === "undefined"
        ? "undefined"
        : undefined;
  if (!nothing || (kind !== loose && kind !== strict)) return [];
  return about(left, kind === loose ? "nothing" : nothing, false);
}
/** Whether nothing behind a statement runs after it. */
function leaves(node: ts.Statement): boolean {
  if (ts.isBlock(node))
    return !!node.statements.length && leaves(node.statements.at(-1)!);
  return ts.isReturnStatement(node) || ts.isThrowStatement(node);
}

const isPlainWord = (type: Type, ...words: string[]) =>
  type.is === "text" && words.includes(type.text);
const isNode = (type: Type) =>
  isPlainWord(type, "React.ReactNode") ||
  (type.is === "named" && type.name === "ReactNode");

/** The names of a file with what the source says about their values. */
export class Locals {
  private readonly bindings: Binding[] = [];
  private readonly named = new Map<string, Binding[]>();
  private readonly references: Reference[] = [];
  private readonly uses = new Map<string, Reference[]>();
  /** Code that belongs to the component around it, and the function it is in. */
  private readonly bound: { name: string; at: number; from: number }[] = [];
  private readonly tests: Test[] = [];
  private readonly facts: Fact[] = [];
  /** Conditions with a name, which tell the same where code looks at that. */
  private readonly aliases: {
    name: string;
    at: number;
    value: ts.Expression;
  }[] = [];
  private readonly functions: Range[] = [];
  private readonly known = new Map<Binding, Value>();
  /** The functions whose result is about to be known. */
  private readonly opened = new Set<number>();
  private readonly handlers: Handler[] = [];
  private readonly assigned = new Set<string>();
  /** The types at the top of the file. One with several declarations has none. */
  private readonly types = new Map<
    string,
    { members?: Member[]; type?: Type; extended?: boolean } | undefined
  >();

  constructor(
    private readonly ast: ts.SourceFile,
    /** Writes a string. */
    private readonly quoted: (text: string) => string,
  ) {
    for (const s of ast.statements) {
      if (!ts.isTypeAliasDeclaration(s) && !ts.isInterfaceDeclaration(s))
        continue;
      const { text } = s.name;
      const isKnown = !s.typeParameters && !this.types.has(text);
      this.types.set(
        text,
        !isKnown
          ? undefined
          : ts.isTypeAliasDeclaration(s)
            ? { type: readType(s.type, ast) }
            : {
                members: readMembers(s.members, ast),
                extended: !!s.heritageClauses,
              },
      );
    }
    const file = { start: 0, end: Infinity };
    this.visit(ast, file, file);
    for (const b of this.bindings) this.list(this.named, b);
    this.references.sort((a, b) => a.at - b.at);
    for (const r of this.references) this.list(this.uses, r);
    // A condition can use others.
    for (let round = 0; round < 3 && this.aliases.length; round++)
      for (const { name, at, value } of this.aliases.splice(0)) {
        const reaches = this.tests.filter(({ range }) =>
          this.uses
            .get(name)
            ?.some(
              (r) => isIn(range, r.at) && this.resolve(name, r.at)?.at === at,
            ),
        );
        for (const { range, reach } of reaches) {
          const holds = this.facts.some(
            (f) => f.reach === reach && isIn(range, f.at) && f.name === name,
          );
          this.test(value, reach, holds || undefined);
        }
        if (!reaches.length) this.aliases.push({ name, at, value });
      }
  }
  private list<T extends { name: string }>(all: Map<string, T[]>, item: T) {
    const own = all.get(item.name);
    if (own) own.push(item);
    else all.set(item.name, [item]);
  }

  private bind(
    name: ts.BindingName,
    scope: Range,
    value: Value,
    origin: Origin = "other",
  ) {
    if (ts.isIdentifier(name)) {
      const at = name.getStart(this.ast);
      this.bindings.push({ name: name.text, at, scope, value, origin });
      return;
    }
    const taken: (string | undefined)[] = [];
    for (const element of name.elements) {
      if (ts.isOmittedExpression(element)) continue;
      const { propertyName, initializer, dotDotDotToken } = element;
      const isObject = ts.isObjectBindingPattern(name);
      const key = propertyName
        ? nameIn(propertyName)
        : ts.isIdentifier(element.name)
          ? element.name.text
          : undefined;
      if (!isObject) this.bind(element.name, scope, unknown);
      else if (dotDotDotToken)
        this.bind(
          element.name,
          scope,
          taken.every((name) => name !== undefined)
            ? { is: "rest", of: value, without: taken as string[] }
            : unknown,
        );
      else {
        taken.push(key);
        this.bind(
          element.name,
          scope,
          key === undefined
            ? unknown
            : { is: "member", of: value, name: key, filled: !!initializer },
        );
      }
    }
  }

  private variable(node: ts.VariableDeclaration, scope: Range) {
    const { ast } = this;
    const { name, type, initializer: value } = node;
    const isConst = !!(node.parent.flags & ts.NodeFlags.Const);
    if (type) {
      this.bind(name, scope, typed(readType(type, ast)), "constant");
      return;
    }
    if (
      value &&
      ts.isArrayBindingPattern(name) &&
      ts.isCallExpression(value) &&
      called(value.expression) === "useState"
    ) {
      const [state, setter, ...more] = name.elements;
      const [first] = value.arguments;
      const given = value.typeArguments?.[0];
      const own = given && readType(given, ast);
      const known: Value = own
        ? typed(first ? own : union([own, word("undefined")]))
        : !first
          ? unknown
          : op(
              "wide",
              isFunction(first)
                ? op("call", functionOf(first, ast))
                : valueOf(first, ast),
            );
      if (state && ts.isBindingElement(state))
        this.bind(
          state.name,
          scope,
          state.initializer || state.dotDotDotToken ? unknown : known,
          "state",
        );
      if (setter && ts.isBindingElement(setter))
        this.bind(
          setter.name,
          scope,
          setter.dotDotDotToken ? unknown : { is: "setter", of: known },
          "state",
        );
      for (const other of more)
        if (ts.isBindingElement(other)) this.bind(other.name, scope, unknown);
      return;
    }
    if (value && isConst && ts.isIdentifier(name))
      this.aliases.push({ name: name.text, at: name.getStart(ast), value });
    const known = value ? valueOf(value, ast) : unknown;
    this.bind(name, scope, isConst ? known : op("wide", known), "constant");
  }

  /** The names in a target of an assignment. */
  private assign(node: ts.Node) {
    if (ts.isParenthesizedExpression(node)) this.assign(node.expression);
    else if (ts.isIdentifier(node)) this.assigned.add(node.text);
    else if (
      ts.isArrayLiteralExpression(node) ||
      ts.isObjectLiteralExpression(node)
    ) {
      const all = (n: ts.Node) => {
        if (ts.isIdentifier(n) && !isLabel(n)) this.assigned.add(n.text);
        ts.forEachChild(n, all);
      };
      all(node);
    }
  }

  /** What is around a name that something uses. */
  private refer(node: ts.Identifier): Reference {
    const { parent } = node;
    const isTag =
      ts.isJsxOpeningElement(parent) || ts.isJsxSelfClosingElement(parent);
    const isCalled =
      ts.isCallExpression(parent) &&
      parent.expression === node &&
      !parent.questionDotToken;
    const [first, second] = isCalled ? parent.arguments : [];
    const path = [node.text];
    let whole: ts.Node = node;
    while (
      ts.isPropertyAccessExpression(whole.parent) &&
      whole.parent.expression === whole
    ) {
      whole = whole.parent;
      path.push((whole as ts.PropertyAccessExpression).name.text);
    }
    return {
      ...{ name: node.text, at: node.getStart(this.ast) },
      alone: isShown(node),
      quiet:
        isHandler(node) ||
        (isCalled &&
          (ts.isExpressionStatement(parent.parent) ||
            (ts.isArrowFunction(parent.parent) &&
              parent.parent.body === parent &&
              isHandler(parent.parent)))),
      simple:
        isCalled &&
        !!first &&
        !second &&
        !ts.isSpreadElement(first) &&
        !isFunction(inside(first)),
      path,
      shown: isShown(whole),
      tag: isTag,
    };
  }

  /** The value of a property that something happening calls. */
  private handle(node: ts.JsxAttribute) {
    const { ast } = this;
    const name = node.name.getText(ast);
    const { initializer } = node;
    if (!/^on[A-Z]/.test(name)) return;
    if (!initializer || !ts.isJsxExpression(initializer)) return;
    const { expression } = initializer;
    if (!expression) return;
    const { tagName } = node.parent.parent;
    const code = inside(expression);
    const tag = tagName.getText(ast);
    this.handlers.push({
      ...{ start: expression.getStart(ast), end: expression.end },
      ...{ name, tag, html: /^[a-z][a-z0-9]*$/.test(tag) },
      untyped:
        isFunction(code) &&
        code.parameters.some((p) => !p.type && !p.initializer),
      isFunction: isFunction(code),
      value: isFunction(code)
        ? functionOf(code, ast)
        : valueOf(expression, ast),
    });
  }

  /**
   * `outer` is the function around the block that is the `scope`. `params` is what the caller of
   * a function passes to it.
   */
  private visit(
    node: ts.Node,
    scope: Range,
    outer: Range,
    params: readonly Value[] = [],
  ): void {
    const { ast } = this;
    const range = this.range(node);
    const own = (
      name: ts.Identifier | undefined,
      scope: Range,
      value = unknown,
      origin: Origin = "other",
    ) => {
      if (name) this.bind(name, scope, value, origin);
    };
    const go = (scope: Range, outer: Range): void =>
      ts.forEachChild(node, (child) => this.visit(child, scope, outer));
    if (ts.isImportDeclaration(node)) {
      const module = (node.moduleSpecifier as ts.StringLiteral).text;
      const add = (name: ts.Identifier, imported: string) =>
        this.bindings.push({
          ...{ name: name.text, at: name.getStart(ast), scope, value: unknown },
          ...{ origin: "other", module, imported },
        });
      const { name, namedBindings: all } = node.importClause ?? {};
      if (name) add(name, "default");
      if (!all) return;
      if (ts.isNamespaceImport(all)) add(all.name, "*");
      else
        for (const e of all.elements)
          add(e.name, (e.propertyName ?? e.name).text);
      return;
    }
    if (ts.isIdentifier(node)) {
      const { parent } = node;
      const isName = (parent as { name?: ts.Node }).name === node;
      const isLocal =
        !isLabel(node) &&
        !(isName && !ts.isShorthandPropertyAssignment(parent)) &&
        !ts.isJsxClosingElement(parent) &&
        !(
          (ts.isJsxOpeningElement(parent) ||
            ts.isJsxSelfClosingElement(parent)) &&
          /^[a-z]/.test(node.text)
        );
      if (isLocal) this.references.push(this.refer(node));
      return;
    }
    if (
      node.kind === ts.SyntaxKind.ThisKeyword ||
      node.kind === ts.SyntaxKind.SuperKeyword
    )
      this.bound.push({ name: node.getText(ast), at: range.start, from: -1 });
    if (ts.isAwaitExpression(node) || ts.isYieldExpression(node))
      this.bound.push({
        name: ts.isAwaitExpression(node) ? "await" : "yield",
        at: range.start,
        from: outer.start,
      });
    // The names in the type of a function mean nothing outside of it.
    if (ts.isFunctionLike(node) && "body" in node) {
      const value = functionOf(node as ts.FunctionLikeDeclaration, ast);
      if (ts.isFunctionDeclaration(node)) own(node.name, scope, value);
      if (ts.isFunctionExpression(node)) own(node.name, range);
      node.typeParameters?.forEach((p) => own(p.name, range));
      node.parameters.forEach((p, index) => {
        const value = p.type
          ? typed(
              p.questionToken
                ? union([readType(p.type, ast), word("undefined")])
                : readType(p.type, ast),
            )
          : p.initializer || p.questionToken
            ? unknown
            : (params[index] ?? unknown);
        this.bind(p.name, range, p.dotDotDotToken ? unknown : value);
      });
      this.functions.push(range);
      return go(range, range);
    }
    if (ts.isClassLike(node)) {
      own(node.name, ts.isClassDeclaration(node) ? scope : range);
      node.typeParameters?.forEach((p) => own(p.name, range));
      return go(range, outer);
    }
    if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) {
      own(node.name, scope, unknown, "type");
      node.typeParameters?.forEach((p) => own(p.name, range, unknown, "type"));
      return go(range, outer);
    }
    if (ts.isEnumDeclaration(node)) own(node.name, scope);
    if (ts.isModuleDeclaration(node) && ts.isIdentifier(node.name))
      own(node.name, scope);
    if (ts.isJsxAttribute(node)) this.handle(node);
    if (ts.isVariableDeclaration(node)) {
      const isVar =
        ts.isVariableDeclarationList(node.parent) &&
        !(node.parent.flags & ts.NodeFlags.BlockScoped);
      if (
        ts.isCatchClause(node.parent) ||
        ts.isForInStatement(node.parent.parent) ||
        ts.isForOfStatement(node.parent.parent)
      )
        this.bind(node.name, scope, unknown);
      else this.variable(node, isVar ? outer : scope);
    }
    /** All that follows in the same block. */
    const below = { start: range.end, end: scope.end };
    if (ts.isIfStatement(node)) {
      const { expression, thenStatement: then, elseStatement: other } = node;
      this.test(expression, this.range(then), true);
      if (other) this.test(expression, this.range(other), false);
      if (leaves(then)) this.test(expression, below, false);
      else if (other && leaves(other)) this.test(expression, below, true);
    }
    if (ts.isWhileStatement(node) || ts.isDoStatement(node)) {
      if (ts.isWhileStatement(node))
        this.test(node.expression, this.range(node.statement), true);
      this.test(node.expression, below);
    }
    if (ts.isForStatement(node) && node.condition) {
      this.test(node.condition, this.range(node.statement), true);
      this.test(node.condition, below);
    }
    if (ts.isConditionalExpression(node)) {
      this.test(node.condition, this.range(node.whenTrue), true);
      this.test(node.condition, this.range(node.whenFalse), false);
    }
    if (ts.isSwitchStatement(node)) {
      const reach = { start: node.caseBlock.getStart(ast), end: scope.end };
      this.look(node.expression, reach, true);
      for (const clause of node.caseBlock.clauses)
        if (ts.isCaseClause(clause)) this.look(clause.expression, reach, true);
    }
    if (ts.isBinaryExpression(node)) {
      const { kind } = node.operatorToken;
      if (logical.has(kind))
        this.test(
          node.left,
          this.range(node.right),
          kind === ts.SyntaxKind.AmpersandAmpersandToken
            ? true
            : kind === ts.SyntaxKind.BarBarToken
              ? false
              : undefined,
        );
      if (
        kind >= ts.SyntaxKind.FirstAssignment &&
        kind <= ts.SyntaxKind.LastAssignment
      )
        this.assign(node.left);
    }
    if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
      if (
        node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken
      )
        this.assign(node.operand);
    }
    if (ts.isExpressionStatement(node) && ts.isCallExpression(node.expression))
      this.guard(node.expression, below);
    if (
      (ts.isForInStatement(node) || ts.isForOfStatement(node)) &&
      !ts.isVariableDeclarationList(node.initializer)
    )
      this.assign(node.initializer);
    if (ts.isCallExpression(node)) {
      const name = called(node.expression);
      if (name && /^use($|[A-Z])/.test(name))
        this.bound.push({ name, at: range.start, from: -1 });
      const { expression: callee } = node;
      const [callback] = node.arguments;
      if (
        name === "map" &&
        ts.isPropertyAccessExpression(callee) &&
        isFunction(callback)
      ) {
        this.visit(callee, scope, outer);
        node.typeArguments?.forEach((t) => this.visit(t, scope, outer));
        const of = valueOf(callee.expression, ast);
        this.visit(callback, scope, outer, [
          op("item", callee.questionDotToken ? op("sure", of) : of),
          plain("number"),
        ]);
        for (const other of node.arguments.slice(1))
          this.visit(other, scope, outer);
        return;
      }
    }
    const isBlock =
      ts.isBlock(node) ||
      ts.isModuleBlock(node) ||
      ts.isCaseBlock(node) ||
      ts.isCatchClause(node) ||
      ts.isForStatement(node) ||
      ts.isForInStatement(node) ||
      ts.isForOfStatement(node);
    go(isBlock ? range : scope, outer);
  }

  private range = (node: ts.Node): Range => ({
    start: node.getStart(this.ast),
    end: node.end,
  });
  private look(node: ts.Node, reach: Range, equal: boolean) {
    this.tests.push({ range: this.range(node), reach, equal });
  }
  /** A condition, and whether it holds in `reach`. */
  private test(node: ts.Expression, reach: Range, holds?: boolean) {
    this.look(node, reach, false);
    const parts = (n: ts.Node) => {
      if (ts.isFunctionLike(n)) return;
      if (ts.isBinaryExpression(n) && equalities.has(n.operatorToken.kind))
        this.look(n, reach, true);
      if (ts.isCallExpression(n)) this.guard(n, reach);
      ts.forEachChild(n, parts);
    };
    parts(node);
    if (holds !== undefined)
      for (const fact of factsOf(node, holds))
        this.facts.push({ ...fact, reach });
  }
  /** A function can say what the type of an argument is. */
  private guard(call: ts.CallExpression, reach: Range) {
    for (const argument of call.arguments)
      if (chainOf(argument)) this.look(argument, reach, true);
  }

  private resolve(name: string, at: number) {
    let found: Binding | undefined;
    for (const b of this.named.get(name) ?? [])
      if (
        isIn(b.scope, at) &&
        (!found ||
          b.scope.end - b.scope.start < found.scope.end - found.scope.start)
      )
        found = b;
    return found;
  }
  private isTop = ({ scope }: Binding) => scope.end === Infinity;

  /** What the file says about a type with a name of its own. */
  private declaration(type: Type) {
    if (type.is !== "named") return;
    const found = this.resolve(type.name, type.at);
    return found && this.isTop(found) ? this.types.get(type.name) : undefined;
  }
  /** A type without the names that the file gives to others. */
  private open(type: Type, depth = 0): Type {
    const own = depth < 8 ? this.declaration(type) : undefined;
    return own?.type ? this.open(own.type, depth + 1) : type;
  }
  /**
   * The member of an object type with this name. It is `null` if the type has none, and undefined
   * if the file does not say it.
   */
  private memberOf(type: Type, name: string): Member | null | undefined {
    const own = this.open(type);
    const declared = this.declaration(own);
    const members = own.is === "object" ? own.members : declared?.members;
    if (members) {
      const all = members.filter((m) => m.name === name);
      if (all.length > 1) return;
      if (all.length) return all[0];
      return declared?.extended || members.some((m) => m.name === undefined)
        ? undefined
        : null;
    }
    if (own.is !== "text" || !own.parts) return;
    const all = own.parts.map((part) => this.memberOf(part, name));
    if (all.includes(undefined)) return;
    const found = all.filter((m) => !!m);
    return found.length > 1 ? undefined : (found[0] ?? null);
  }
  /** Whether nothing that is no comparison can say more about a value than this type. */
  private isSolid(type: Type): boolean {
    const own = this.open(type);
    return own.is === "text"
      ? /^(string|number|bigint|symbol|Date)$/.test(own.text)
      : own.is === "named"
        ? !!this.declaration(own)?.members
        : own.is === "generic"
          ? own.name === "Omit"
          : own.is === "object" || own.is === "array" || own.is === "function";
  }

  /**
   * What the code around a place found out about the start of a path with a type. It is undefined
   * if Studio cannot tell, and otherwise the type at that place.
   */
  private typeAt(
    { name, at: own }: Binding,
    path: readonly string[],
    type: Type,
    at: number,
  ): Type | undefined {
    if (isPlainWord(type, "boolean") || isNode(type)) return type;
    const open = this.open(type);
    const isSolid = this.isSolid(type);
    if (isSolid && (open.is === "array" || open.is === "function")) return type;
    const rest = sure(open);
    // Its members say nothing but that it is there.
    const isWhole = !!rest && this.isSolid(rest);
    const gone = new Set<string>();
    for (const r of this.uses.get(name) ?? []) {
      if (r.at === at || !path.every((part, i) => r.path[i] === part)) continue;
      const isMember = r.path.length > path.length;
      if (isMember && isSolid) continue;
      const seen = this.tests.filter(
        (t) =>
          (t.equal || !isSolid) && isIn(t.range, r.at) && isIn(t.reach, at),
      );
      if (!seen.length || this.resolve(name, r.at)?.at !== own) continue;
      // A member can say which one of several objects it is.
      if (isMember && !isWhole) return;
      // Nobody knows when a function runs, and what a member is then.
      if (
        path.length > 1 &&
        this.functions.some((f) => isIn(f, at) && !isIn(f, r.at))
      )
        return;
      const facts = this.facts.filter(
        (f) => f.at === r.at && f.length === path.length && isIn(f.reach, at),
      );
      for (const { not } of facts) {
        if (not !== "undefined") gone.add("null");
        if (not !== "null") gone.add("undefined");
      }
      if (!facts.length) return;
    }
    if (!gone.size) return type;
    if (open.is !== "union") return this.isKnown(open) ? type : undefined;
    // What is something is no empty text either.
    if (
      open.of.some((t) => t.is === "text" && /^(""|''|0|false)$/.test(t.text))
    )
      return;
    const left = open.of.filter((t) => !isPlainWord(t, ...gone));
    return left.length === open.of.length
      ? type
      : left.length
        ? union(left)
        : undefined;
  }
  /** The member of which a place could need what the code around it found out. */
  private narrowOf(
    found: Binding,
    type: Type | undefined,
    use: Reference,
    at: number,
  ) {
    let own = type;
    for (let length = 2; length <= use.path.length; length++) {
      const path = use.path.slice(0, length);
      const rest = own && sure(this.open(own));
      const member = rest && this.memberOf(rest, path[length - 1]);
      own =
        member?.type &&
        (member.optional
          ? union([member.type, word("undefined")])
          : member.type);
      const isSeen = (this.uses.get(found.name) ?? []).some(
        (r) =>
          r.at !== use.at &&
          path.every((part, i) => r.path[i] === part) &&
          this.tests.some((t) => isIn(t.range, r.at) && isIn(t.reach, at)) &&
          this.resolve(r.name, r.at) === found,
      );
      if (!isSeen) continue;
      if (
        use.shown &&
        length === use.path.length &&
        own &&
        this.isShowable(own)
      )
        continue;
      const now = own && this.typeAt(found, path, own, at);
      if (!now || flatType(now) !== flatType(own!)) return path;
    }
  }
  /** Whether React can show every value of a type. */
  private isShowable(type: Type): boolean {
    const own = this.open(type);
    return own.is === "union"
      ? own.of.every((t) => this.isShowable(t))
      : isNode(own) ||
          (own.is === "text" &&
            (wideOf(own.text) !== undefined ||
              /^(string|number|boolean|null|undefined)$/.test(own.text)));
  }

  /** The type of what is known about a value, or nothing if the source does not say it. */
  private typeOf(value: Value, isWide: boolean): Type | undefined {
    switch (value.is) {
      case "type":
        return value.type;
      case "literal":
        return union(
          value.of.map((text) => word(isWide ? wideOf(text)! : text)),
        );
      case "node":
        return this.react("ReactNode");
      case "object": {
        const members = value.members.map(
          ([name, value]): Member | undefined => {
            const type = this.typeOf(this.settle(value), true);
            return (
              type && {
                ...{ name, key: name, optional: false, type },
                from: { start: 0, end: 0 },
              }
            );
          },
        );
        return members.every((m) => !!m)
          ? { is: "object", members: members as Member[] }
          : undefined;
      }
      case "list": {
        const of = this.typeOf(this.settle(value.items[0]), true);
        return of && { is: "array", of };
      }
      case "function": {
        const { params, result, isAsync, at } = value;
        // One that calls itself.
        if (this.opened.has(at)) return;
        this.opened.add(at);
        const type = this.typeOf(this.settle(result), false);
        this.opened.delete(at);
        return (
          type && {
            ...{ is: "function", params },
            result: isAsync
              ? { is: "generic", name: "Promise", of: [type] }
              : type,
          }
        );
      }
    }
  }

  /** What is known about the value of a name, apart from what code finds out about it. */
  private settled(binding: Binding): Value {
    const known = this.known.get(binding);
    if (known) return known;
    // It can have itself in it.
    this.known.set(binding, unknown);
    const value = this.settle(binding.value);
    this.known.set(binding, value);
    return value;
  }
  /** What is known about a value after following the names it comes from. */
  private settle(value: Value): Value {
    const settle = (value: Value) => this.settle(value);
    switch (value.is) {
      case "name": {
        const { name, at } = value;
        const found = this.resolve(name, at);
        if (!found) return name === "undefined" ? plain(name) : unknown;
        if (this.assigned.has(name)) return unknown;
        const own = this.settled(found);
        if (own.is !== "type" && !(own.is === "literal" && own.of[1]))
          return own;
        const type = this.typeAt(found, [name], this.typeOf(own, false)!, at);
        return !type ? unknown : own.is === "type" ? typed(type) : own;
      }
      case "member":
        return this.settleMember(value, settle(value.of));
      case "rest": {
        const of = settle(value.of);
        if (of.is !== "type") return unknown;
        const { type } = of;
        const { without } = value;
        const own = this.open(type);
        if (own.is !== "object" && !this.declaration(own)?.members)
          return unknown;
        if (type.is === "object")
          return typed({
            is: "object",
            members: type.members.filter(
              (m) => m.name === undefined || !without.includes(m.name),
            ),
          });
        if (type.is !== "named") return unknown;
        const names = without.map((name) => word(this.quoted(name)));
        return typed(
          names.length
            ? { is: "generic", name: "Omit", of: [type, union(names)] }
            : type,
        );
      }
      case "list": {
        const items = value.items.map(settle);
        const types = items.map((item) => this.typeOf(item, true));
        const [first] = types;
        const isSame =
          !!first && types.every((t) => t && flatType(t) === flatType(first));
        return isSame ? { is: "list", items: [items[0]] } : unknown;
      }
      case "op":
        return this.operate(value, value.of);
    }
    return value;
  }

  private settleMember(
    value: Extract<Value, { is: "member" }>,
    of: Value,
  ): Value {
    const { name, filled } = value;
    if (of.is === "object") {
      const found = of.members.find(([own]) => own === name);
      return found ? this.settle(found[1]) : unknown;
    }
    if (name === "length" && (of.is === "list" || of.is === "literal"))
      return of.is === "list" || of.of.every((t) => wideOf(t) === "string")
        ? plain("number")
        : unknown;
    if (of.is !== "type") return unknown;
    const own = this.open(of.type);
    if (name === "length" && (own.is === "array" || isPlainWord(own, "string")))
      return plain("number");
    const member = this.memberOf(of.type, name);
    if (member?.type) {
      const { type, optional } = member;
      if (!filled)
        return this.settlePath(
          value,
          optional ? union([type, word("undefined")]) : type,
        );
      const isMaybe =
        this.open(type).is === "union" && isNullable(this.open(type));
      const rest = isMaybe ? sure(this.open(type), true) : type;
      return rest ? typed(rest) : unknown;
    }
    // The type itself says it, even if another file has it.
    const isNamed =
      (own.is === "named" ||
        (own.is === "generic" && own.at !== undefined) ||
        (own.is === "text" && !!own.from)) &&
      ["named", "text", "index", "generic"].includes(of.type.is);
    if (member === null || !isNamed) return unknown;
    const index: Type = { is: "index", of: of.type, key: this.quoted(name) };
    return filled
      ? typed({
          is: "generic",
          name: "Exclude",
          of: [index, word("undefined")],
        })
      : this.settlePath(value, index);
  }
  /** A member with this type, unless the code around it knows more. */
  private settlePath(value: Value, type: Type): Value {
    const pathOf = (
      value: Value,
    ): { at: number; path: string[] } | undefined => {
      if (value.is === "name") return { at: value.at, path: [value.name] };
      if (value.is === "op" && value.op === "sure") return pathOf(value.of[0]);
      const of = value.is === "member" ? pathOf(value.of) : undefined;
      return (
        of && { ...of, path: [...of.path, (value as { name: string }).name] }
      );
    };
    const own = pathOf(value);
    const found = own && this.resolve(own.path[0], own.at);
    const now = found ? this.typeAt(found, own.path, type, own.at) : type;
    return now ? typed(now) : unknown;
  }

  private operate(
    { op: name }: Extract<Value, { is: "op" }>,
    [a, b]: Value[],
  ): Value {
    const settle = (value: Value) => this.settle(value);
    const type = (value: Value) => {
      const type = this.typeOf(settle(value), false);
      return type && this.open(type);
    };
    /** What a type is that every literal in it has room in. */
    const wide = (value: Value) => {
      const type = this.typeOf(settle(value), true);
      return type && this.open(type);
    };
    const is = (type: Type | undefined, text: string) =>
      !!type &&
      (type.is === "union" ? type.of : [type]).every(
        (t) => t.is === "text" && (t.text === text || wideOf(t.text) === text),
      );
    const maybe = (type: Type | undefined) => (type ? typed(type) : unknown);
    /** One of two values. */
    const both = (one: Type | undefined, two: Value) => {
      const other = this.typeOf(settle(two), false);
      return one && other ? typed(union([one, other])) : unknown;
    };
    switch (name) {
      case "item": {
        const list = settle(a);
        if (list.is === "list") return settle(list.items[0]);
        const own = list.is === "type" && this.open(list.type);
        return own && own.is === "array" ? typed(own.of) : unknown;
      }
      case "wide":
      case "unit": {
        const value = settle(a);
        return value.is === "literal" && (name === "wide" || !value.of[1])
          ? maybe(this.typeOf(value, true))
          : value;
      }
      case "number":
        return [a, b].some((v) => v && is(wide(v), "number"))
          ? plain("number")
          : unknown;
      case "plus": {
        const types = [wide(a), wide(b)];
        if (types.some((t) => is(t, "string"))) return plain("string");
        return types.every((t) => is(t, "number")) ? plain("number") : unknown;
      }
      case "and":
        return [a, b].every((v) => is(wide(v), "boolean"))
          ? plain("boolean")
          : unknown;
      case "either": {
        const [one, two] = [settle(a), settle(b)];
        if (one.is === "literal" && two.is === "literal")
          return { is: "literal", of: [...new Set([...one.of, ...two.of])] };
        const nodes = [one, two].filter((v) => v.is === "node");
        const isNothing = (v: Value) =>
          v.is === "node" ||
          (v.is === "type" && isPlainWord(v.type, "null", "undefined"));
        if (nodes.length && isNothing(one) && isNothing(two)) return nodes[0];
        return both(this.typeOf(one, false), two);
      }
      case "or": {
        const one = wide(a);
        if (!one || is(one, "boolean"))
          return one && is(wide(b), "boolean") ? plain("boolean") : unknown;
        const parts = one.is === "union" ? one.of : [one];
        if (parts.some((t) => isPlainWord(t, "boolean"))) return unknown;
        return both(sure(one), b);
      }
      case "else": {
        const one = type(a);
        return one && isNullable(one) ? both(sure(one), b) : maybe(one);
      }
      case "sure": {
        const value = settle(a);
        if (value.is !== "type") return value;
        const own = this.open(value.type);
        if (isNullable(own)) return maybe(sure(own));
        return this.isKnown(own) ? value : unknown;
      }
      case "maybe": {
        const value = settle(a);
        const result = settle(b);
        if (value.is !== "type") return result;
        const own = this.open(value.type);
        if (!this.isKnown(own)) return unknown;
        return isNullable(own) ? both(word("undefined"), result) : result;
      }
      case "new":
        return a.is === "name" &&
          a.name === "Date" &&
          !this.resolve(a.name, a.at)
          ? plain("Date")
          : unknown;
      case "call": {
        if (a.is === "name" && !this.resolve(a.name, a.at))
          return Object.hasOwn(globals, a.name)
            ? plain(globals[a.name])
            : unknown;
        const value = settle(a);
        if (value.is === "setter") return plain("void");
        if (value.is === "function") {
          const own = this.typeOf(value, false);
          return own?.is === "function" ? typed(own.result) : unknown;
        }
        const own = value.is === "type" && this.open(value.type);
        return own && own.is === "function" ? typed(own.result) : unknown;
      }
    }
    return this.operateMethod(name.slice("method ".length), a, b);
  }
  /** Whether a type cannot be `null` in a way that Studio does not see. */
  private isKnown(type: Type): boolean {
    return type.is === "union"
      ? type.of.every((t) => this.isKnown(this.open(t)))
      : this.isSolid(type) ||
          (type.is === "text" &&
            (wideOf(type.text) !== undefined ||
              /^(boolean|null|undefined|void)$/.test(type.text)));
  }

  /** What a method gives back. `given` is the same of the function that it gets. */
  private operateMethod(name: string, a: Value, given: Value): Value {
    if (a.is === "name" && !this.resolve(a.name, a.at))
      return a.name === "Math"
        ? plain("number")
        : a.name === "Object" && name === "keys"
          ? { is: "list", items: [plain("string")] }
          : unknown;
    const type = this.typeOf(this.settle(a), true);
    if (!type) return unknown;
    const own = this.open(type);
    const simple = (kind: "string" | "number" | "list" | "date") => {
      const result = methodOf(kind, name);
      return result ? plain(result) : unknown;
    };
    if (own.is === "array") {
      if (name === "map") return { is: "list", items: [given] };
      const same = typed({ is: "array", of: own.of });
      if (listAgain.has(name)) return same;
      // A function that looks for some of a union can say so with its type.
      const isObject = this.open(own.of).is !== "text" && this.isSolid(own.of);
      if (isObject && isPlain(this.settle(given))) {
        if (name === "filter") return same;
        if (name === "find") return typed(union([own.of, word("undefined")]));
      }
      return simple("list");
    }
    if (isPlainWord(own, "string"))
      return name === "split"
        ? { is: "list", items: [plain("string")] }
        : simple("string");
    if (isPlainWord(own, "number")) return simple("number");
    return isPlainWord(own, "Date") ? simple("date") : unknown;
  }

  /** How the file calls a type of React, or nothing if React is something else in it. */
  private react(name: string): Type | undefined {
    const own = this.bindings.filter((b) => b.module === "react");
    const single = own.find((b) => b.imported === name);
    if (single) return word(single.name);
    const whole = own.find((b) => ["*", "default"].includes(b.imported!));
    if (!whole && this.bindings.some((b) => b.name === "React")) return;
    return word(`${whole?.name ?? "React"}.${name}`);
  }
  private reactOf(name: string, ...of: Type[]): Type | undefined {
    const own = this.react(name);
    return own?.is === "text"
      ? { is: "generic", name: own.text, of }
      : undefined;
  }

  /** The type of what a property such as `onClick` has, if it can be the one of a prop. */
  private handlerType(handler: Handler): Type | undefined {
    const { name, tag, html, value, start } = handler;
    const [base, member] = tag.split(".");
    const found = this.resolve(base, start);
    const isNox =
      found?.module === NOX &&
      !generic.has(member ?? (found.imported === "*" ? "" : found.imported!));
    const props =
      html || (found && (found.module !== undefined || this.isTop(found)))
        ? this.reactOf(
            "ComponentProps",
            word(html ? this.quoted(tag) : `typeof ${tag}`),
          )
        : undefined;
    const given = props && {
      ...{ is: "index" as const, of: props, key: this.quoted(name) },
    };
    if (handler.untyped) return html || isNox ? given : undefined;
    const own = this.settle(value);
    if (own.is === "setter") {
      const type = this.typeOf(this.settle(own.of), true);
      return type && setterType(type);
    }
    const type = this.typeOf(own, false);
    if (own.is !== "function") {
      if (type && this.open(type).is === "function") return type;
      return (html || isNox) && !handler.isFunction ? given : undefined;
    }
    const isQuiet =
      type?.is === "function" &&
      /^(void|Promise<void>)$/.test(flatType(type.result));
    if (isQuiet) return type;
    if (html || isNox)
      return { is: "function", params: own.params, result: word("void") };
    return own.params.length ? type : given;
  }

  /** Whether code uses anything that only exists in the function around it. */
  isFree(run: Range) {
    const isIn = (at: number) => run.start <= at && at < run.end;
    return (
      !this.bound.some((b) => isIn(b.at) && b.from < run.start) &&
      this.references.every((r) => {
        if (!isIn(r.at)) return true;
        const found = this.resolve(r.name, r.at);
        if (!found) return r.name !== "arguments";
        return isIn(found.at) || this.isTop(found);
      })
    );
  }

  /** A hook that code calls. */
  hookIn = (run: Range) =>
    this.bound.find((b) => isIn(run, b.at) && b.name.startsWith("use"))?.name;

  /**
   * What a range needs from outside. `without` stays where it is. `alone` is for a component in a
   * file of its own.
   */
  needs(run: Range, without: Range | undefined, alone: boolean): Needs {
    const own = (at: number) =>
      isIn(run, at) && !(without && isIn(without, at));
    const references = this.references
      .filter((r) => own(r.at))
      .sort((a, b) => a.at - b.at);
    const isOuter = (at: number, place: Range) => {
      const found = this.resolve(references.find((r) => r.at === at)!.name, at);
      return !found || !isIn(run, found.at) || isIn(place, found.at);
    };
    /** What can stay with the use of the component, with its type. */
    const free = this.handlers.flatMap((h) => {
      if (!own(h.start)) return [];
      const inside = references.filter((r) => isIn(h, r.at));
      if (!inside.every((r) => isOuter(r.at, h))) return [];
      // Outside of the run, nothing knows what a check in it found out.
      const isTold = inside.some(({ name, at }) =>
        this.tests.some(
          (t) =>
            isIn(run, t.range.start) &&
            !isIn(h, t.range.start) &&
            isIn(t.reach, at) &&
            references.some((r) => r.name === name && isIn(t.range, r.at)),
        ),
      );
      if (isTold) return [];
      const type = this.handlerType(h);
      return type && !isTall(type) ? [{ ...h, type }] : [];
    });
    const staying = new Set<(typeof free)[number]>();
    /** Leaves everything at these places where it is, if that is possible. */
    const leave = (places: readonly number[]) => {
      const all = places.map((at) => free.find((h) => isIn(h, at)));
      if (!all.length || !all.every((h) => !!h)) return false;
      for (const handler of all) staying.add(handler!);
      return true;
    };
    const bound = this.bound
      .filter((b) => own(b.at) && b.from < run.start)
      .sort((a, b) => a.at - b.at);
    for (const { name, at } of bound) if (!leave([at])) throw tied(name);

    const imports = new Set<string>();
    const types = new Set<string>();
    /** The type of a prop, with what it needs of the file. */
    const take = (type: Type) => {
      for (const range of sourcesOf(type))
        for (const { name, at } of this.references) {
          if (!isIn(range, at)) continue;
          const found = this.resolve(name, at);
          if (!found) continue;
          if (found.module !== undefined) imports.add(name);
          else if (!this.isTop(found)) throw inner(name, "type");
          else if (!alone) continue;
          else if (found.origin === "type") types.add(name);
          else throw declared(name);
        }
      const text = flatType(type);
      for (const b of this.bindings)
        if (b.module === "react" && hasWord(text, b.name)) imports.add(b.name);
    };
    /** The type of a value that these references use. */
    const typeFor = (found: Binding, uses: readonly Reference[]): Type => {
      const { name } = found;
      if (["key", "ref"].includes(name)) throw kept(name);
      if (uses.some((r) => r.tag)) throw inner(name, "component");
      if (found.origin === "type") throw inner(name, "type");
      if (this.assigned.has(name)) throw changing(name);
      const value = this.settled(found);
      let type: Type | undefined;
      if (value.is === "setter") {
        const of = this.typeOf(this.settle(value.of), true);
        const state = of && this.reactOf("SetStateAction", of);
        type = !of
          ? undefined
          : uses.every((r) => r.simple)
            ? setterType(of)
            : state && this.reactOf("Dispatch", state);
      } else if (value.is === "function" && uses.every((r) => r.quiet))
        type = this.typeOf(value, false) ?? {
          ...{ is: "function", params: value.params, result: word("void") },
        };
      else
        type = this.typeOf(
          value,
          uses.every((r) => r.alone),
        );
      if (!type) throw untyped(found);
      if (value.is !== "setter" && value.is !== "function") {
        const now = this.typeAt(found, [name], type, run.start);
        if (now) type = now;
        else if (!(uses.every((r) => r.alone) && this.isShowable(type)))
          throw checked(name);
        for (const use of uses) {
          const isSolid = this.isSolid(type);
          // A condition with a name says nothing about a property.
          const isTold = this.tests.some(
            (t) =>
              (t.equal || !isSolid) &&
              !isIn(run, t.range.start) &&
              isIn(t.reach, use.at) &&
              !isIn(t.reach, run.start) &&
              (this.uses.get(name) ?? []).some((r) => isIn(t.range, r.at)),
          );
          if (isTold && !(use.shown && this.isShowable(type)))
            throw checked(name);
          const narrow = this.narrowOf(found, type, use, run.start);
          if (narrow) throw checked(narrow.join("."));
        }
      }
      if (isTall(type)) throw tall(name);
      return type;
    };
    /** The names from around the range, with where they are used. */
    const outside = () => {
      const all = new Map<Binding, Reference[]>();
      for (const r of references) {
        if ([...staying].some((h) => isIn(h, r.at))) continue;
        const found = this.resolve(r.name, r.at);
        if (!found) {
          if (r.name === "arguments" && !leave([r.at])) throw tied(r.name);
          continue;
        }
        if (isIn(run, found.at)) continue;
        all.set(found, [...(all.get(found) ?? []), r]);
      }
      return all;
    };
    const check = (found: Binding, uses: readonly Reference[]) => {
      const { name } = found;
      if (found.module !== undefined) return;
      if (!this.isTop(found)) {
        const type = typeFor(found, uses);
        take(type);
        return type;
      }
      if (!alone) return;
      if (found.origin !== "type") throw declared(name);
      types.add(name);
    };
    for (const [found, uses] of outside())
      try {
        const isSetter =
          !this.isTop(found) && this.settled(found).is === "setter";
        if (!(isSetter && leave(uses.map((r) => r.at)))) check(found, uses);
      } catch (reason) {
        if (!leave(uses.map((r) => r.at))) throw reason;
      }

    imports.clear();
    types.clear();
    const props: (Prop & { at: number })[] = [];
    const add = (name: string, type: Type, value: string, at: number) => {
      const isMaybe =
        type.is === "union" && type.of.some((t) => isPlainWord(t, "undefined"));
      const rest = isMaybe ? sure(type, true) : undefined;
      props.push({ name, type: rest ?? type, optional: !!rest, value, at });
    };
    for (const [found, uses] of outside()) {
      const { name } = found;
      if (found.module !== undefined) imports.add(name);
      const type = check(found, uses);
      if (type) add(name, type, name, uses[0].at);
    }
    const taken = new Set([
      ...references.map((r) => r.name),
      ...this.bindings.filter((b) => isIn(run, b.at)).map((b) => b.name),
    ]);
    const moved: Needs["moved"] = [];
    for (const handler of [...staying].sort((a, b) => a.start - b.start)) {
      const { start, end, type } = handler;
      let { name } = handler;
      for (let n = 2; taken.has(name); n++) name = `${handler.name}${n}`;
      taken.add(name);
      take(type);
      moved.push({ range: { start, end }, name });
      add(name, type, this.ast.text.slice(start, end), start);
    }
    props.sort((a, b) => a.at - b.at);
    return {
      props: props.map(({ at: _, ...prop }) => prop),
      ...{ moved, imports, types },
    };
  }
}

/** Whether a type has this name in it, and not as a part of something else. */
export const hasWord = (text: string, name: string) =>
  text.split(name).some((before, i, all) => {
    const after = all[i + 1];
    return (
      after !== undefined &&
      !/[\w$."'`]$/.test(before) &&
      !/^[\w$"'`]/.test(after)
    );
  });
/** All that braces between tags have. */
const isShown = (node: ts.Node) =>
  ts.isJsxExpression(node.parent) &&
  !node.parent.dotDotDotToken &&
  !ts.isJsxAttribute(node.parent.parent);
const isIn = (range: Range, at: number) => range.start <= at && at < range.end;
/** All of the value of a property such as `onClick`. */
function isHandler(node: ts.Node) {
  const { parent } = node;
  return (
    ts.isJsxExpression(parent) &&
    ts.isJsxAttribute(parent.parent) &&
    ts.isIdentifier(parent.parent.name) &&
    /^on[A-Z]/.test(parent.parent.name.text)
  );
}
const isPlain = (value: Value) => value.is !== "unknown";
const setterType = (of: Type): Type => ({
  ...{ is: "function", params: [{ name: "value", type: of }] },
  result: word("void"),
});
