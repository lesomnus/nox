import ts from "typescript";
import { EditError } from "./error";
import { hasSemicolons } from "./imports";
import {
  afterOnLine,
  beforeOnLine,
  indentOf,
  newlineOf,
  type Change,
  type Range,
} from "./layout";
import { isNameTaken, wrapper } from "./scope";
import type { Style } from "./style";

// Gives a component of the file one more prop, with a default so that its uses stay as they are.

type Component =
  | ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.ArrowFunction;

const cannot = (why: string) =>
  new EditError("needs_scope", `${why} Add the property in the source.`);

const reserved = new Set(
  (
    "arguments as async await break case catch class const continue debugger default delete do else " +
    "enum eval export extends false finally for function if implements import in instanceof " +
    "interface key let new null package private protected public ref return static super switch " +
    "this throw true try typeof undefined var void while with yield"
  ).split(" "),
);
export function checkProp(name: string) {
  if (!/^[a-z][A-Za-z0-9]*$/.test(name) || reserved.has(name))
    throw new EditError(
      "invalid_name",
      "Start with a small letter, and use only letters and digits.",
    );
}

/** Properties that only exist together with others, so that they have no type of their own. */
const dependent: Record<string, readonly string[]> = {
  DatePicker: ["defaultValue", "value"],
  Form: ["action", "disabled", "method"],
  LinkButton: ["detail", "inactive"],
  Section: ["disabled"],
};
export const dependsOnOthers = (component: string, name: string) =>
  Object.hasOwn(dependent, component) && dependent[component].includes(name);

const isCapital = (name: ts.Node | undefined) =>
  !!name && ts.isIdentifier(name) && /^[A-Z]/.test(name.text);
const isDefault = (node: ts.FunctionDeclaration) =>
  !!node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);

/** The function of the component around an element. */
export function functionAround(node: ts.Node): Component {
  for (let at = node; at.parent; at = at.parent) {
    if (ts.isClassLike(at)) throw cannot("This component is a class.");
    if (ts.isFunctionDeclaration(at)) {
      if (!isCapital(at.name) && !isDefault(at)) continue;
      return at;
    }
    if (!ts.isArrowFunction(at) && !ts.isFunctionExpression(at)) continue;
    let outer: ts.Node = at.parent;
    while (ts.isParenthesizedExpression(outer)) outer = outer.parent;
    if (ts.isExportAssignment(outer)) return at;
    if (ts.isVariableDeclaration(outer) && isCapital(outer.name)) {
      if (outer.type)
        throw cannot("The type of this component is next to its name.");
      return at;
    }
    if (ts.isCallExpression(outer)) {
      const { expression: to } = outer;
      const name = ts.isPropertyAccessExpression(to) ? to.name : to;
      if (ts.isIdentifier(name) && wrapper.test(name.text))
        throw cannot(`This component is made with ${name.text}.`);
    }
  }
  throw cannot("Studio does not find the component of this layer.");
}

/** The name of a component, if it has one. */
function nameOf(fn: Component) {
  if (!ts.isArrowFunction(fn) && fn.name) return fn.name.text;
  let outer: ts.Node = fn.parent;
  while (ts.isParenthesizedExpression(outer)) outer = outer.parent;
  return ts.isVariableDeclaration(outer) && ts.isIdentifier(outer.name)
    ? outer.name.text
    : undefined;
}
const count = (node: ts.Node, is: (node: ts.Node) => boolean): number => {
  let found = is(node) ? 1 : 0;
  ts.forEachChild(node, (child) => void (found += count(child, is)));
  return found;
};
const isNamed = (node: ts.Node | undefined, name: string) =>
  !!node && ts.isIdentifier(node) && node.text === name;

/** How the file calls a type of React. */
export function reactType(ast: ts.SourceFile, name: string) {
  let whole: string | undefined;
  for (const s of ast.statements) {
    if (!ts.isImportDeclaration(s) || !s.importClause) continue;
    if ((s.moduleSpecifier as ts.StringLiteral).text !== "react") continue;
    const { name: single, namedBindings: names } = s.importClause;
    whole ??= single?.text;
    if (!names) continue;
    if (ts.isNamespaceImport(names)) {
      whole ??= names.name.text;
      continue;
    }
    for (const e of names.elements)
      if ((e.propertyName ?? e.name).text === name) return e.name.text;
  }
  // The types of React have a global name as well.
  const other = (node: ts.Node) =>
    isNamed(node, "React") &&
    !(ts.isQualifiedName(node.parent) && node.parent.left === node);
  if (!whole && count(ast, other))
    throw cannot("React is something else in this file.");
  return `${whole ?? "React"}.${name}`;
}

/** The members of the type of the props, between their braces. */
type Members = {
  range: Range;
  nodes: readonly ts.TypeElement[];
  kind: "inline" | "alias" | "interface";
};
function membersOf(ast: ts.SourceFile, type: ts.TypeNode): Members {
  const literal = (node: ts.TypeLiteralNode, kind: "inline" | "alias") => ({
    range: { start: node.getStart(ast), end: node.end },
    nodes: node.members,
    kind,
  });
  if (ts.isTypeLiteralNode(type)) return literal(type, "inline");
  const unknown = cannot("Studio cannot add to the type of the props.");
  if (
    !ts.isTypeReferenceNode(type) ||
    !ts.isIdentifier(type.typeName) ||
    type.typeArguments
  )
    throw unknown;
  const { text } = type.typeName;
  const own = ast.statements.filter(
    (s): s is ts.InterfaceDeclaration | ts.TypeAliasDeclaration =>
      (ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)) &&
      s.name.text === text,
  );
  const [only] = own;
  if (own.length !== 1 || only.typeParameters) throw unknown;
  if (
    count(ast, (n) => isNamed(n, text) && !ts.isExportSpecifier(n.parent)) > 2
  )
    throw cannot(`Something else uses ${text} as well.`);
  if (ts.isTypeAliasDeclaration(only)) {
    if (!ts.isTypeLiteralNode(only.type)) throw unknown;
    return literal(only.type, "alias");
  }
  if (only.heritageClauses) throw unknown;
  const start = ast.text.indexOf("{", only.name.end);
  return {
    range: { start, end: only.end },
    nodes: only.members,
    kind: "interface",
  };
}

const memberName = ({ name }: ts.TypeElement) =>
  name && (ts.isIdentifier(name) || ts.isStringLiteral(name))
    ? name.text
    : undefined;
const comment = /\/[/*]/;

/** The parts of a list between braces, and how they are apart. */
type List = {
  range: Range;
  items: readonly Range[];
  /** Between two items, on one line and on lines of their own. */
  sign: string;
  apart: string;
  /** After the last one, if each has a line. */
  last: string;
};

/** Gives every item of a list on one line a line of its own, with a new one before `at`. */
function spread(
  source: string,
  { range, items, apart, last }: List,
  text: string,
  at: number,
  indent: string,
  unit: string,
): Change[] {
  const newline = newlineOf(source);
  const line = newline + indent + unit;
  const lead = (i: number) => line + (i === at ? text + apart + line : "");
  const end = { start: items.at(-1)?.end ?? range.start + 1, end: range.end };
  const tail =
    at === items.length
      ? items.length
        ? apart + line + text
        : line + text
      : "";
  return [
    ...items.map(({ start }, i) => ({
      start: i ? items[i - 1].end : range.start + 1,
      end: start,
      text: (i ? apart : "") + lead(i),
    })),
    { ...end, end: end.end - 1, text: `${tail}${last}${newline}${indent}` },
  ];
}
/** Adds a line to a list that has one for every item. */
function addLine(
  source: string,
  { items, apart, last }: List,
  text: string,
  at: number,
): Change[] {
  const newline = newlineOf(source);
  if (at < items.length) {
    const { start } = items[at];
    const line = newline + indentOf(source, start);
    return [{ start, end: start, text: text + apart + line }];
  }
  const { start, end } = items.at(-1)!;
  const line = newline + indentOf(source, start) + text;
  const rest = afterOnLine(source, end).replace(/\r$/, "");
  const [signed] = /^[ \t]*[,;]?/.exec(rest)!;
  const has = !!signed.trim();
  const after = rest.slice(has ? signed.length : 0);
  // A comment at the end of the line stays with what it is about.
  const free = /^[ \t]*(\/\/.*|\/\*((?!\*\/).)*\*\/[ \t]*)?$/.test(after);
  const to = free ? end + rest.length : end + (has ? signed.length : 0);
  const tail = line + (has ? signed.trim() : last);
  // Members can do without a sign on lines of their own.
  if (has || !apart) return [{ start: to, end: to, text: tail }];
  return to === end
    ? [{ start: end, end, text: apart + tail }]
    : [
        { start: end, end, text: apart },
        { start: to, end: to, text: tail },
      ];
}
/** Adds an item to a list on one line. */
function addItem(
  { range, items, sign }: List,
  text: string,
  at: number,
  pad: string,
): Change[] {
  if (!items.length)
    return [
      { start: range.start + 1, end: range.end - 1, text: pad + text + pad },
    ];
  const { start, end } = items[Math.min(at, items.length - 1)];
  return at < items.length
    ? [{ start, end: start, text: `${text}${sign} ` }]
    : [{ start: end, end, text: `${sign} ${text}` }];
}

/** Where the elements go that become a default. It takes no room. */
export const MARK = "\0";
export type Prop = {
  name: string;
  type: string;
  /** Its default for a line with this indentation. */
  value: (indent: string) => string;
  /** Whether the default needs several lines. */
  tall: boolean;
};

/** What has to change around the body of a component for it to have one more prop. */
export function addProp(
  ast: ts.SourceFile,
  fn: Component,
  prop: Prop,
  style: Style,
): Change[] {
  const source = ast.text;
  const { pad } = style;
  const { name, type, tall } = prop;
  const end = hasSemicolons(ast, style) ? ";" : "";
  const [param, ...others] = fn.parameters;
  if (others.length)
    throw cannot("This component takes more than its properties.");
  const own = nameOf(fn);
  if (isNameTaken(fn, name))
    throw new EditError(
      "name_taken",
      `${name} already means something else in this component.`,
    );
  if (
    ts.isFunctionDeclaration(fn) &&
    own !== undefined &&
    count(
      ast,
      (n) => ts.isFunctionDeclaration(n) && n !== fn && isNamed(n.name, own),
    )
  )
    throw cannot("This component has several signatures.");
  const member = `${name}?: ${type}`;
  const item = (indent: string) => `${name} = ${prop.value(indent)}`;

  /** What is on the line of the body, up to where it can break. */
  const tailFrom = (at: number) => {
    const body = fn.body!;
    const start = body.getStart(ast);
    const open = ts.isBlock(body) ? "{" : "(";
    return (source.slice(at, start) + open).split(/\r?\n/)[0];
  };
  const fits = (at: number, head: string, tail: string) =>
    style.columns(beforeOnLine(source, at) + head.replace(MARK, "") + tail) <=
    style.width;

  if (!param) {
    if (own !== undefined) {
      const isPlain = (n: ts.Node) => {
        const { parent } = n;
        return (
          ts.isJsxOpeningLikeElement(parent) ||
          ts.isJsxClosingElement(parent) ||
          ts.isExportSpecifier(parent) ||
          ts.isExportAssignment(parent) ||
          ts.isPropertyAccessExpression(parent) ||
          (parent as ts.NamedDeclaration).name === n
        );
      };
      if (count(ast, (n) => isNamed(n, own) && !isPlain(n)))
        throw cannot(`Code uses ${own} without properties.`);
    }
    const from = ts.isArrowFunction(fn)
      ? fn.equalsGreaterThanToken.getStart(ast)
      : fn.body!.getStart(ast);
    const [, open, inner] =
      /^([^()]*\()([ \t\r\n]*)\)/.exec(
        source.slice(
          ts.isArrowFunction(fn) || !fn.name ? fn.getStart(ast) : fn.name.end,
          from,
        ),
      ) ?? [];
    if (open === undefined || fn.typeParameters)
      throw cannot("Studio cannot add to the parameters of this component.");
    const start =
      (ts.isArrowFunction(fn) || !fn.name ? fn.getStart(ast) : fn.name.end) +
      open.length;
    const range = { start, end: start + inner.length };
    const indent = indentOf(source, start);
    const short = `{${pad}${item(indent)}${pad}}: {${pad}${member}${pad}}`;
    if (!tall && fits(start, short, tailFrom(range.end)))
      return [{ ...range, text: short }];
    const newline = newlineOf(source);
    const inside = indent + style.deeper(indent, source);
    return [
      {
        ...range,
        text: `{${newline}${inside}${item(inside)}${style.comma}${newline}${indent}}: {${newline}${inside}${member}${end}${newline}${indent}}`,
      },
    ];
  }

  const { name: pattern } = param;
  if (!ts.isObjectBindingPattern(pattern))
    throw cannot("This component does not take its properties apart.");
  if (param.initializer || param.dotDotDotToken || !param.type)
    throw cannot("Studio cannot add to the parameters of this component.");
  const members = membersOf(ast, param.type);
  if (
    members.nodes.some((m) => !m.name || memberName(m) === undefined) ||
    pattern.elements.some((e) => isNamed(e.propertyName, name))
  )
    throw cannot("Studio cannot add to the type of the props.");
  if (members.nodes.some((m) => memberName(m) === name))
    throw new EditError("name_taken", `This component has ${name} already.`);

  const isBroken = ({ range, items }: List) =>
    source.slice(range.start, items[0]?.start ?? range.end).includes("\n");
  const rest = pattern.elements.findIndex((e) => e.dotDotDotToken);
  const taken: List = {
    range: { start: pattern.getStart(ast), end: pattern.end },
    items: pattern.elements.map((e) => ({
      start: e.getStart(ast),
      end: e.end,
    })),
    sign: ",",
    apart: ",",
    // Nothing can follow the rest.
    last: rest < 0 ? style.comma : "",
  };
  const place = rest < 0 ? taken.items.length : rest;
  const types: List = {
    range: members.range,
    items: members.nodes.map((m) => {
      const stop = /[,;]$/.test(m.getText(ast)) ? 1 : 0;
      return { start: m.getStart(ast), end: m.end - stop };
    }),
    sign: ";",
    apart: end,
    last: end,
  };
  const last = types.items.length;
  const isPlain = ({ range }: List) =>
    !comment.test(source.slice(range.start, range.end));
  const flat = (list: List, changes: readonly Change[]) =>
    changes.reduceRight(
      (text, c) =>
        text.slice(0, c.start - list.range.start) +
        c.text +
        text.slice(c.end - list.range.start),
      source.slice(list.range.start, list.range.end),
    );

  const { start } = taken.range;
  const indent = indentOf(source, start);
  const unit = style.deeper(indent, source);
  const inline = members.kind === "inline";
  const short = addItem(taken, item(indent), place, pad);
  const typed = addItem(types, member, last, pad);
  const between = source.slice(taken.range.end, members.range.start);
  const oneLine =
    !tall &&
    fits(
      start,
      flat(taken, short) + (inline ? between + flat(types, typed) : ""),
      tailFrom(inline ? types.range.end : taken.range.end),
    );
  const isTall = isBroken(taken) || (inline && isBroken(types));
  const wide =
    isTall || (!oneLine && isPlain(taken) && (!inline || isPlain(types)));

  /** One of the lists, with lines of its own for what is in it or without. */
  const change = (list: List, text: string, at: number, lines: boolean) =>
    isBroken(list) && list.items.length
      ? addLine(source, list, text, at)
      : lines
        ? spread(
            source,
            list,
            text,
            at,
            indentOf(source, list.range.start),
            style.deeper(indentOf(source, list.range.start), source),
          )
        : addItem(list, text, at, pad);
  const at = taken.items.length
    ? indentOf(source, taken.items[0].start)
    : indent + unit;
  const deep = isBroken(taken) && taken.items.length ? at : indent + unit;
  const changes = change(taken, item(wide ? deep : indent), place, wide);
  const alias =
    members.kind === "interface"
      ? !types.items.length
      : inline
        ? wide
        : isPlain(types) &&
          !fits(
            types.range.start,
            flat(types, typed),
            afterOnLine(source, types.range.end).replace(/\r$/, ""),
          );
  return [...changes, ...change(types, member, last, alias)];
}
