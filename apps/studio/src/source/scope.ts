import ts from "typescript";
import { lastOf } from "./array";

export type Declaration = {
  node: ts.Node;
  name: string;
  /** Where the name is. */
  at: number;
  start: number;
  end: number;
  scope: { start: number; end: number };
  shared: boolean;
};
type Reference = { name: string; at: number; repeated: boolean };

export const wrapper = /^(memo|forwardRef|observer|with[A-Z][\w$]*)$/;

const isScope = (node: ts.Node) =>
  ts.isSourceFile(node) ||
  ts.isBlock(node) ||
  ts.isModuleBlock(node) ||
  ts.isSwitchStatement(node) ||
  ts.isForStatement(node) ||
  ts.isForInStatement(node) ||
  ts.isForOfStatement(node);

export const isIntrinsic = (tag: string) =>
  /^[a-z]/.test(tag) || tag.includes("-");

const isJsxTag = (node: ts.Node) =>
  ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node);

// Identifiers that use a declared value. Names, types, exports and the object of a member access do not count.
function isReference(node: ts.Identifier) {
  const parent = node.parent as ts.Node & {
    name?: ts.Node;
    propertyName?: ts.Node;
    label?: ts.Node;
  };
  if (ts.isShorthandPropertyAssignment(parent)) return true;
  if ([parent.name, parent.propertyName, parent.label].includes(node))
    return false;
  if (isJsxTag(parent)) return !isIntrinsic(node.text);
  if (
    (ts.isPropertyAccessExpression(parent) ||
      ts.isElementAccessExpression(parent)) &&
    parent.expression === node
  )
    return false;
  if (
    ts.isExpressionWithTypeArguments(parent) &&
    ts.isHeritageClause(parent.parent)
  )
    return false;
  return !(
    ts.isJsxClosingElement(parent) ||
    ts.isJsxNamespacedName(parent) ||
    ts.isExportAssignment(parent)
  );
}

function calleeName({ expression }: ts.CallExpression) {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
}

// Calling a helper or wrapping a component once does not repeat it. Being handed to any other call may.
function isRepeated(node: ts.Node) {
  const { parent } = node;
  let from = node;
  if (
    ts.isCallExpression(parent) &&
    (parent.expression === node || wrapper.test(calleeName(parent) ?? ""))
  )
    from = parent;
  for (let p = from.parent; p; p = p.parent)
    if (ts.isCallExpression(p)) return true;
  return false;
}

// Resolve local declarations by name and enclosing block, then find the ones rendered more than once.
export function analyze(ast: ts.SourceFile) {
  const declarations: Declaration[] = [];
  const references: Reference[] = [];
  const regions: Declaration["scope"][] = [];
  function visit(node: ts.Node, scope: Declaration["scope"]) {
    if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
    if (
      ((ts.isFunctionDeclaration(node) && node.body) ||
        ts.isClassDeclaration(node) ||
        (ts.isVariableDeclaration(node) && node.initializer)) &&
      node.name &&
      ts.isIdentifier(node.name)
    )
      declarations.push({
        node,
        name: node.name.text,
        at: node.name.getStart(ast),
        start: node.getStart(ast),
        end: node.end,
        scope,
        shared: false,
      });
    if (ts.isIdentifier(node) && isReference(node))
      references.push({
        name: node.text,
        at: node.getStart(ast),
        repeated: isRepeated(node),
      });
    const inner = isScope(node) ? { start: node.pos, end: node.end } : scope;
    if (inner !== scope || ts.isFunctionLike(node))
      regions.push({ start: node.pos, end: node.end });
    ts.forEachChild(node, (child) => visit(child, inner));
  }
  visit(ast, { start: 0, end: ast.end });

  const contains = (r: { start: number; end: number }, at: number) =>
    r.start <= at && at < r.end;
  function resolve(name: string, at: number) {
    let found: Declaration | undefined;
    for (const d of declarations)
      if (
        d.name === name &&
        contains(d.scope, at) &&
        (!found ||
          d.scope.end - d.scope.start < found.scope.end - found.scope.start)
      )
        found = d;
    return found;
  }
  /** Whether both places see the same local names. */
  function isSameScope(a: number, b: number) {
    const closest = (at: number) =>
      regions
        .filter((r) => contains(r, at))
        .reduce<
          Declaration["scope"] | undefined
        >((best, r) => (best && best.end - best.start <= r.end - r.start ? best : r), undefined);
    return closest(a) === closest(b);
  }
  /** The innermost component around a place that is rendered more than once. */
  const sharedAt = (at: number) =>
    lastOf(declarations, (d) => d.shared && contains(d, at));

  const uses = new Map<Declaration, Reference[]>();
  for (const reference of references) {
    const target = resolve(reference.name, reference.at);
    if (target) uses.set(target, [...(uses.get(target) ?? []), reference]);
  }
  for (const [target, refs] of uses)
    target.shared =
      refs.length > 1 || refs.some((r) => r.repeated || contains(target, r.at));
  for (let changed = true; changed; ) {
    changed = false;
    for (const [target, refs] of uses)
      if (!target.shared && refs.some((r) => !!sharedAt(r.at)))
        changed = target.shared = true;
  }
  return { declarations, resolve, sharedAt, isSameScope };
}

/** Whether an identifier is only a name of something, such as a property. */
export const isLabel = (node: ts.Identifier) => {
  const { parent } = node;
  if (ts.isExportSpecifier(parent) || ts.isJsxNamespacedName(parent))
    return true;
  if (isJsxTag(parent) || ts.isJsxClosingElement(parent))
    return isIntrinsic(node.text);
  if (ts.isImportSpecifier(parent) || ts.isBindingElement(parent))
    return parent.propertyName === node;
  if (ts.isParameter(parent))
    return ts.isIndexSignatureDeclaration(parent.parent);
  if (ts.isQualifiedName(parent)) return parent.right === node;
  if (ts.isTypePredicateNode(parent)) return true;
  if (ts.isImportTypeNode(parent)) return parent.qualifier === node;
  if (ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent))
    return parent.label === node;
  return (
    (ts.isPropertyAccessExpression(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isAccessor(parent) ||
      ts.isEnumMember(parent) ||
      ts.isJsxAttribute(parent) ||
      ts.isMetaProperty(parent) ||
      ts.isNamedTupleMember(parent) ||
      ts.isNamespaceExport(parent) ||
      ts.isImportAttribute(parent)) &&
    parent.name === node
  );
};

// Whether importing `name` would collide with a binding or capture a reference, such as the global Image.
export function isNameTaken(ast: ts.Node, name: string) {
  const visit = (node: ts.Node): boolean =>
    (ts.isIdentifier(node) && node.text === name && !isLabel(node)) ||
    (ts.forEachChild(node, visit) ?? false);
  return visit(ast);
}
