import ts from "typescript";
import { EditError } from "./error";
import type { Range } from "./layout";
import { isLabel } from "./scope";

/** What the source says about the value of a name, before the names it depends on are known. */
type Known =
  | { is: "type"; node: ts.TypeNode }
  /** A constant with its own type, such as `"sm"`, and the one that has room for others. */
  | { is: "literal"; text: string; wide: string }
  | { is: "plain"; text: string }
  /** An object with plain members. */
  | { is: "shape"; members: [name: string, type: string][] }
  | { is: "list"; item: Known }
  | { is: "setter" }
  | { is: "unknown" }
  | { is: "same"; name: string; at: number }
  | { is: "item"; name: string; at: number }
  | { is: "member"; of: Known; name: string; filled: boolean };
type Binding = {
  name: string;
  at: number;
  scope: Range;
  known: Known;
  /** Its module, if it is imported. */
  module?: string;
};
type Reference = {
  name: string;
  at: number;
  /** All that braces between tags have. */
  alone: boolean;
};

const unknown: Known = { is: "unknown" };
const plain = (text: string): Known => ({ is: "plain", text });
const tied = (name: string) =>
  new EditError(
    "needs_scope",
    `${name} belongs to the component around it. Select less, or change it in the source.`,
  );
const untyped = (name: string) =>
  new EditError(
    "needs_scope",
    `Studio cannot tell the type of ${name}. Write its type in the source, or select less.`,
  );
const declared = (name: string) =>
  new EditError(
    "needs_scope",
    `${name} is declared in this file, which the new file cannot use. Create the component in this file instead.`,
  );

/** The type of a literal and whether it can be one itself. */
function literal(node: ts.Expression): Known | undefined {
  const text = node.getText();
  const number =
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken
      ? node.operand
      : node;
  if (ts.isNumericLiteral(number))
    return { is: "literal", text, wide: "number" };
  if (ts.isStringLiteral(node)) return { is: "literal", text, wide: "string" };
  if (
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword
  )
    return { is: "literal", text, wide: "boolean" };
}
const wide = (known: Known | undefined): Known =>
  known?.is === "literal" ? plain(known.wide) : unknown;

/** What every item of a list has, if all of them are alike. */
function itemOf(list: ts.ArrayLiteralExpression): Known {
  const shapes = list.elements.map((item): Known => {
    if (!ts.isObjectLiteralExpression(item)) return wide(literal(item));
    const members: [string, string][] = [];
    for (const member of item.properties) {
      if (!ts.isPropertyAssignment(member)) return unknown;
      const value = wide(literal(member.initializer));
      if (!ts.isIdentifier(member.name) || value.is !== "plain") return unknown;
      members.push([member.name.text, value.text]);
    }
    return members.length ? { is: "shape", members } : unknown;
  });
  const [first] = shapes;
  const isSame = (other: Known) =>
    JSON.stringify(other) === JSON.stringify(first);
  return first && shapes.every(isSame) ? first : unknown;
}

const nameIn = (key: ts.PropertyName | undefined) =>
  key && (ts.isIdentifier(key) || ts.isStringLiteral(key))
    ? key.text
    : undefined;
/** The name of a function that a call is about. */
function called(node: ts.Expression) {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name))
    return node.name.text;
}
const isFunction = (
  node: ts.Node | undefined,
): node is ts.ArrowFunction | ts.FunctionExpression =>
  !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));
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

/** The names of a file with what the source says about their values. */
export class Locals {
  private readonly bindings: Binding[] = [];
  private readonly references: Reference[] = [];
  /** Code that belongs to the component around it, and the function it is in. */
  private readonly bound: { name: string; at: number; from: number }[] = [];
  /** Where code can find out more about a value than its type says. */
  private readonly tests: Range[] = [];
  /** The same for a text or a number. */
  private readonly equal: Range[] = [];
  private readonly assigned = new Set<string>();
  /** The object types that the file declares. One with several declarations has none. */
  private readonly types = new Map<
    string,
    readonly ts.TypeElement[] | undefined
  >();

  constructor(private readonly ast: ts.SourceFile) {
    for (const s of ast.statements) {
      if (!ts.isTypeAliasDeclaration(s) && !ts.isInterfaceDeclaration(s))
        continue;
      const isPlain =
        !s.typeParameters &&
        !(ts.isInterfaceDeclaration(s) && s.heritageClauses);
      const members = ts.isInterfaceDeclaration(s)
        ? s.members
        : ts.isTypeLiteralNode(s.type)
          ? s.type.members
          : undefined;
      const { text } = s.name;
      this.types.set(
        text,
        isPlain && !this.types.has(text) ? members : undefined,
      );
    }
    const file = { start: 0, end: Infinity };
    this.visit(ast, file, file);
  }

  private bind(name: ts.BindingName, scope: Range, known: Known) {
    if (ts.isIdentifier(name)) {
      const at = name.getStart(this.ast);
      this.bindings.push({ name: name.text, at, scope, known });
      return;
    }
    for (const element of name.elements) {
      if (ts.isOmittedExpression(element)) continue;
      const { propertyName, initializer, dotDotDotToken } = element;
      const key = propertyName
        ? nameIn(propertyName)
        : ts.isIdentifier(element.name)
          ? element.name.text
          : undefined;
      const isKnown =
        ts.isObjectBindingPattern(name) &&
        !dotDotDotToken &&
        key !== undefined &&
        (!initializer || !!literal(initializer));
      this.bind(
        element.name,
        scope,
        isKnown
          ? { is: "member", of: known, name: key, filled: !!initializer }
          : unknown,
      );
    }
  }

  private variable(node: ts.VariableDeclaration, scope: Range) {
    const { name, type, initializer: value } = node;
    if (!(node.parent.flags & ts.NodeFlags.Const)) {
      this.bind(name, scope, unknown);
      return;
    }
    if (type) {
      this.bind(name, scope, { is: "type", node: type });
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
      const known: Known = !first
        ? unknown
        : given
          ? { is: "type", node: given }
          : wide(literal(first));
      if (state && ts.isBindingElement(state))
        this.bind(
          state.name,
          scope,
          state.initializer || state.dotDotDotToken ? unknown : known,
        );
      if (setter && ts.isBindingElement(setter))
        this.bind(setter.name, scope, { is: "setter" });
      for (const other of more)
        if (ts.isBindingElement(other)) this.bind(other.name, scope, unknown);
      return;
    }
    const known: Known = !value
      ? unknown
      : ts.isArrayLiteralExpression(value)
        ? { is: "list", item: itemOf(value) }
        : ts.isIdentifier(value)
          ? { is: "same", name: value.text, at: value.getStart(this.ast) }
          : (literal(value) ?? unknown);
    this.bind(name, scope, known);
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

  /**
   * `outer` is the function around the block that is the `scope`. `params` is what the caller of
   * a function passes to it.
   */
  private visit(
    node: ts.Node,
    scope: Range,
    outer: Range,
    params: readonly Known[] = [],
  ): void {
    const { ast } = this;
    const range = { start: node.getStart(ast), end: node.end };
    const own = (name: ts.Identifier | undefined, scope: Range) => {
      if (name) this.bind(name, scope, unknown);
    };
    const go = (scope: Range, outer: Range): void =>
      ts.forEachChild(node, (child) => this.visit(child, scope, outer));
    if (ts.isImportDeclaration(node)) {
      const module = (node.moduleSpecifier as ts.StringLiteral).text;
      const add = ({ text }: ts.Identifier, at: number) =>
        this.bindings.push({ name: text, at, scope, known: unknown, module });
      const { name, namedBindings: all } = node.importClause ?? {};
      if (name) add(name, name.getStart(ast));
      if (!all) return;
      if (ts.isNamespaceImport(all)) add(all.name, all.name.getStart(ast));
      else for (const e of all.elements) add(e.name, e.name.getStart(ast));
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
      if (isLocal)
        this.references.push({
          name: node.text,
          at: range.start,
          alone:
            ts.isJsxExpression(parent) &&
            !parent.dotDotDotToken &&
            !ts.isJsxAttribute(parent.parent),
        });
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
      if (ts.isFunctionDeclaration(node)) own(node.name, scope);
      if (ts.isFunctionExpression(node)) own(node.name, range);
      node.typeParameters?.forEach((p) => own(p.name, range));
      node.parameters.forEach((p, index) => {
        const known: Known = p.type
          ? { is: "type", node: p.type }
          : p.initializer
            ? unknown
            : (params[index] ?? unknown);
        this.bind(
          p.name,
          range,
          p.dotDotDotToken || p.questionToken ? unknown : known,
        );
      });
      return go(range, range);
    }
    if (ts.isClassLike(node)) {
      own(node.name, ts.isClassDeclaration(node) ? scope : range);
      node.typeParameters?.forEach((p) => own(p.name, range));
      return go(range, outer);
    }
    if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) {
      own(node.name, scope);
      node.typeParameters?.forEach((p) => own(p.name, range));
      return go(range, outer);
    }
    if (ts.isEnumDeclaration(node)) own(node.name, scope);
    if (ts.isModuleDeclaration(node) && ts.isIdentifier(node.name))
      own(node.name, scope);
    if (ts.isVariableDeclaration(node)) {
      const isVar =
        ts.isVariableDeclarationList(node.parent) &&
        !(node.parent.flags & ts.NodeFlags.BlockScoped);
      if (ts.isCatchClause(node.parent)) this.bind(node.name, scope, unknown);
      else this.variable(node, isVar ? outer : scope);
    }
    if (ts.isIfStatement(node) || ts.isWhileStatement(node))
      this.test(node.expression);
    if (ts.isDoStatement(node)) this.test(node.expression);
    if (ts.isForStatement(node) && node.condition) this.test(node.condition);
    if (ts.isConditionalExpression(node)) this.test(node.condition);
    if (ts.isSwitchStatement(node)) {
      this.test(node.expression);
      this.equal.push(this.range(node.expression));
    }
    if (ts.isBinaryExpression(node)) {
      const { kind } = node.operatorToken;
      if (logical.has(kind)) this.test(node.left);
      if (equalities.has(kind)) {
        this.tests.push(range);
        this.equal.push(range);
      }
      if (
        kind >= ts.SyntaxKind.FirstAssignment &&
        kind <= ts.SyntaxKind.LastAssignment
      )
        this.assign(node.left);
    }
    if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
      if (node.operator === ts.SyntaxKind.ExclamationToken)
        this.test(node.operand);
      if (
        node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken
      )
        this.assign(node.operand);
    }
    if (ts.isExpressionStatement(node) && ts.isCallExpression(node.expression))
      this.guard(node.expression);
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
        ts.isIdentifier(callee.expression) &&
        isFunction(callback)
      ) {
        const { expression: list } = callee;
        const at = list.getStart(ast);
        this.visit(callee, scope, outer);
        node.typeArguments?.forEach((t) => this.visit(t, scope, outer));
        this.visit(callback, scope, outer, [
          { is: "item", name: list.text, at },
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
  private test(node: ts.Expression) {
    this.tests.push(this.range(node));
    const calls = (n: ts.Node) => {
      if (ts.isCallExpression(n)) this.guard(n);
      ts.forEachChild(n, calls);
    };
    calls(node);
  }
  /** A function can say what the type of an argument is. */
  private guard(call: ts.CallExpression) {
    for (const argument of call.arguments)
      if (!isFunction(argument)) {
        this.tests.push(this.range(argument));
        this.equal.push(this.range(argument));
      }
  }

  private resolve(name: string, at: number) {
    let found: Binding | undefined;
    for (const b of this.bindings)
      if (
        b.name === name &&
        b.scope.start <= at &&
        at < b.scope.end &&
        (!found ||
          b.scope.end - b.scope.start < found.scope.end - found.scope.start)
      )
        found = b;
    return found;
  }
  private isTop = ({ scope }: Binding) => scope.end === Infinity;

  /** The members of an object type. */
  private membersOf(node: ts.TypeNode) {
    if (ts.isTypeLiteralNode(node)) return node.members;
    if (!ts.isTypeReferenceNode(node) || node.typeArguments) return;
    if (!ts.isIdentifier(node.typeName)) return;
    const { text } = node.typeName;
    const found = this.resolve(text, node.typeName.getStart(this.ast));
    return found && this.isTop(found) ? this.types.get(text) : undefined;
  }

  /** What is known about a value after following the names it comes from. */
  private settle(known: Known, depth = 0): Known {
    if (depth > 8) return unknown;
    if (known.is === "same" || known.is === "item") {
      const found = this.resolve(known.name, known.at);
      if (!found || this.assigned.has(known.name)) return unknown;
      const value = this.settle(found.known, depth + 1);
      if (known.is === "same") return value;
      if (value.is === "list") return this.settle(value.item, depth + 1);
      if (value.is !== "type" || !ts.isArrayTypeNode(value.node))
        return unknown;
      let node = value.node.elementType;
      while (ts.isParenthesizedTypeNode(node)) node = node.type;
      return { is: "type", node };
    }
    if (known.is !== "member") return known;
    const of = this.settle(known.of, depth + 1);
    if (of.is === "shape") {
      const type = of.members.find(([name]) => name === known.name)?.[1];
      return type === undefined || known.filled ? unknown : plain(type);
    }
    if (of.is !== "type") return unknown;
    const all = this.membersOf(of.node)?.filter(
      (m) => nameIn(m.name) === known.name,
    );
    const [member, second] = all ?? [];
    if (!member || second || !ts.isPropertySignature(member) || !member.type)
      return unknown;
    // It can be missing, and nothing takes its place.
    if (member.questionToken && !known.filled) return unknown;
    const { type } = member;
    if (known.filled && /\bundefined\b/.test(type.getText(this.ast)))
      return unknown;
    return { is: "type", node: type };
  }

  /** The type of a name as it is written, or nothing if the source does not say it. */
  private typeOf(binding: Binding, run: Range, alone: boolean) {
    const { name } = binding;
    if (this.assigned.has(name)) return;
    const known = this.settle(binding.known);
    if (known.is === "literal") return alone ? known.wide : known.text;
    if (known.is === "shape") return known.members;
    if (known.is !== "plain" && known.is !== "type") return;
    const text =
      known.is === "plain" ? known.text : known.node.getText(this.ast);
    if (/[\r\n]/.test(text)) return;
    const isAnything =
      text === "boolean" ||
      text === "ReactNode" ||
      text === "React.ReactNode" ||
      (known.is === "type" && ts.isArrayTypeNode(known.node));
    const seen = isAnything
      ? []
      : text === "string" || text === "number"
        ? this.equal
        : this.tests;
    const isTested = this.references.some(
      (r) =>
        r.name === name &&
        !(run.start <= r.at && r.at < run.end) &&
        seen.some((t) => t.start <= r.at && r.at < t.end) &&
        this.resolve(name, r.at) === binding,
    );
    return isTested ? undefined : text;
  }

  /**
   * What a range needs from outside: the props with their types, and the names of the imports.
   * `without` stays where it is. `alone` is for a component in a file of its own.
   */
  needs(run: Range, without: Range | undefined, alone: boolean) {
    const isIn = (r: Range, at: number) => r.start <= at && at < r.end;
    const own = (at: number) =>
      isIn(run, at) && !(without && isIn(without, at));
    const [first] = this.bound
      .filter((b) => own(b.at) && b.from < run.start)
      .sort((a, b) => a.at - b.at);
    if (first) throw tied(first.name);
    const props = new Map<string, string | [string, string][]>();
    const imports = new Set<string>();
    const take = (list: readonly Reference[], isType: boolean) => {
      for (const { name, at } of list) {
        const found = this.resolve(name, at);
        if (!found) {
          if (name === "arguments") throw tied(name);
          continue;
        }
        if (isIn(run, found.at) && !isType) continue;
        if (found.module !== undefined) imports.add(name);
        else if (this.isTop(found)) {
          if (alone) throw declared(name);
        } else if (isType) throw untyped(name);
        else if (!props.has(name)) {
          if (["key", "ref"].includes(name)) throw tied(name);
          const known = this.settle(found.known);
          if (known.is === "setter") throw tied(name);
          const uses = list.filter((r) => r.name === name);
          const type = this.typeOf(
            found,
            run,
            uses.every((r) => r.alone),
          );
          if (type === undefined) throw untyped(name);
          props.set(name, type);
          if (known.is !== "type") continue;
          const range = this.range(known.node);
          take(
            this.references.filter((r) => isIn(range, r.at)),
            true,
          );
        }
      }
    };
    const references = this.references
      .filter((r) => own(r.at))
      .sort((a, b) => a.at - b.at);
    take(references, false);
    return { props: [...props], imports };
  }
}
