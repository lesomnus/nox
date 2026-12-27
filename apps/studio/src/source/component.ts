import ts from "typescript";
import type { PropField } from "../../../../tooling/catalog";
import { scalar } from "./literal";

type Fields = Map<string, PropField>;

/** The kind of editor a type needs, if it is one of the simple ones. */
function fieldOf(type: ts.TypeNode | undefined): PropField | undefined {
  if (!type) return;
  const isEmpty = (t: ts.TypeNode) =>
    t.kind === ts.SyntaxKind.UndefinedKeyword ||
    (ts.isLiteralTypeNode(t) && t.literal.kind === ts.SyntaxKind.NullKeyword);
  if (ts.isUnionTypeNode(type)) {
    const types = type.types.filter((t) => !isEmpty(t));
    if (types.length === 1) return fieldOf(types[0]);
    const options = types.flatMap((t) =>
      ts.isLiteralTypeNode(t) && ts.isStringLiteral(t.literal)
        ? [t.literal.text]
        : [],
    );
    return options.length && options.length === types.length
      ? { kind: "choice", options }
      : undefined;
  }
  switch (type.kind) {
    case ts.SyntaxKind.StringKeyword:
      return { kind: "text" };
    case ts.SyntaxKind.NumberKeyword:
      return { kind: "number", signed: true };
    case ts.SyntaxKind.BooleanKeyword:
      return { kind: "boolean" };
  }
  if (ts.isLiteralTypeNode(type) && ts.isStringLiteral(type.literal))
    return { kind: "choice", options: [type.literal.text] };
  if (ts.isTypeReferenceNode(type)) {
    const { typeName } = type;
    const name = ts.isIdentifier(typeName) ? typeName : typeName.right;
    if (name.text === "ReactNode") return { kind: "text", slot: true };
    if (["ReactElement", "Element"].includes(name.text))
      return name.text === "Element" && ts.isIdentifier(typeName)
        ? undefined
        : { kind: "slot" };
  }
}

/** The props a component declares in the file, for the types an editor can offer. */
export function declaredProps(
  ast: ts.SourceFile,
  declaration: ts.Node,
): Fields {
  const fields: Fields = new Map();
  const type = propsType(declaration);
  const members = type && membersOf(ast, type);
  for (const member of members ?? []) {
    if (!ts.isPropertySignature(member)) continue;
    const { name } = member;
    if (!ts.isIdentifier(name) && !ts.isStringLiteral(name)) continue;
    const field = fieldOf(member.type);
    if (field && !unsettable(name.text))
      fields.set(name.text, {
        ...field,
        ...(!member.questionToken && { required: true }),
      });
  }
  return fields;
}
const unsettable = (name: string) => ["key", "ref", "children"].includes(name);

/** What a component gives its props if nobody passes them, as far as that is a plain value. */
export function defaultsOf(declaration: ts.Node) {
  const defaults = new Map<string, string | number | boolean>();
  const pattern = propsParameter(declaration)?.name;
  if (!pattern || !ts.isObjectBindingPattern(pattern)) return defaults;
  for (const { propertyName, name, initializer } of pattern.elements) {
    const key = propertyName ?? name;
    const value = scalar(initializer);
    if (
      (ts.isIdentifier(key) || ts.isStringLiteral(key)) &&
      value !== undefined
    )
      defaults.set(key.text, value as string | number | boolean);
  }
  return defaults;
}

/** The first parameter of a component. */
function propsParameter(node: ts.Node): ts.ParameterDeclaration | undefined {
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node)
  )
    return node.parameters[0];
  if (!ts.isVariableDeclaration(node) || !node.initializer) return;
  let value: ts.Expression = node.initializer;
  // memo(function Card(props: Props) {})
  while (ts.isCallExpression(value) && value.arguments.length)
    value = value.arguments[0];
  return propsParameter(value);
}
function propsType(node: ts.Node): ts.TypeNode | undefined {
  // const Card: FC<Props> = …
  if (ts.isVariableDeclaration(node) && node.initializer && node.type)
    return ts.isTypeReferenceNode(node.type)
      ? node.type.typeArguments?.[0]
      : undefined;
  return propsParameter(node)?.type;
}
function membersOf(ast: ts.SourceFile, type: ts.TypeNode) {
  if (ts.isTypeLiteralNode(type)) return type.members;
  if (!ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) return;
  const name = type.typeName.text;
  for (const outer of ast.statements) {
    if (ts.isInterfaceDeclaration(outer) && outer.name.text === name)
      return outer.members;
    if (ts.isTypeAliasDeclaration(outer) && outer.name.text === name)
      return ts.isTypeLiteralNode(outer.type) ? outer.type.members : undefined;
  }
}

/** The kind an attribute of an unknown component seems to have. */
export function inferField(
  expr: ts.Node | undefined,
  quoted: boolean,
): PropField {
  const value = quoted ? "" : expr ? scalar(expr) : true;
  if (typeof value === "number") return { kind: "number", signed: true };
  if (typeof value === "boolean") return { kind: "boolean" };
  return { kind: "text" };
}
/** Attributes that are not properties a designer sets. */
export const isHidden = (name: string) =>
  unsettable(name) || /^on[A-Z]/.test(name);
