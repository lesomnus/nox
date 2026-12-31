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
import { problemWith, suggestion } from "./prop-name";
import { isLabel, isNameTaken, wrapper } from "./scope";
import type { Style } from "./style";
import {
  flatType,
  parametersOf,
  readType,
  typeBehind,
  type Taken,
  type Type,
} from "./types";

// Gives a component of the file one more prop, with a default so that its uses stay as they are.

type Component =
  | ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.ArrowFunction;

const cannot = (why: string) =>
  new EditError("needs_scope", `${why} Add the property in the source.`);

export function checkProp(name: string) {
  const problem = problemWith(name);
  if (problem) throw new EditError("invalid_name", problem);
}
/** Says why a name is taken, with one like it that is not. */
function nameTaken(
  why: string,
  name: string,
  isTaken: (name: string) => boolean,
) {
  let i = 2;
  while (isTaken(name + i)) i++;
  // What is inside has no other name.
  const other = name === "children" ? "" : suggestion(name + i);
  return new EditError("name_taken", why + other);
}

/** Properties that only exist together with others, so that they have no type of their own. */
const dependent: Record<string, readonly string[]> = {
  DatePicker: ["defaultValue", "value"],
  Form: ["action", "disabled", "method"],
  LinkButton: ["detail", "inactive", "plain"],
  Section: ["disabled"],
};
export const dependsOnOthers = (component: string, name: string) =>
  Object.hasOwn(dependent, component) && dependent[component].includes(name);

const isCapital = (name: ts.Node | undefined) =>
  !!name && ts.isIdentifier(name) && /^[A-Z]/.test(name.text);
const isDefault = (node: ts.FunctionDeclaration) =>
  !!node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);

/** A component, and what is around its function. */
export type Owner = {
  fn: Component;
  /** `memo(…)` or `forwardRef(…)`. */
  call?: ts.CallExpression;
  /** It gets a ref as well. */
  forwards: boolean;
  /** The type of its properties, if that is not next to them. */
  type?: ts.TypeNode;
};
const unwrapped = (node: ts.Node): ts.Node =>
  ts.isParenthesizedExpression(node.parent) ? unwrapped(node.parent) : node;
const lastName = (node: ts.Node) =>
  ts.isIdentifier(node)
    ? node.text
    : ts.isPropertyAccessExpression(node)
      ? node.name.text
      : ts.isQualifiedName(node)
        ? node.right.text
        : undefined;

/** The component around an element. */
export function ownerAround(node: ts.Node): Owner {
  for (let at = node; at.parent; at = at.parent) {
    if (ts.isClassLike(at)) throw cannot("This component is a class.");
    if (ts.isFunctionDeclaration(at)) {
      if (!isCapital(at.name) && !isDefault(at)) continue;
      return { fn: at, forwards: false };
    }
    if (!ts.isArrowFunction(at) && !ts.isFunctionExpression(at)) continue;
    let outer = unwrapped(at);
    const owner: Owner = { fn: at, forwards: false };
    for (
      let call = outer.parent;
      ts.isCallExpression(call);
      call = outer.parent
    ) {
      const name = lastName(call.expression);
      if (!name || !wrapper.test(name)) break;
      if (name !== "memo" && name !== "forwardRef")
        throw cannot(`This component is made with ${name}.`);
      if (call.arguments.length > 1)
        throw cannot(
          `The second argument of ${name} decides which properties matter.`,
        );
      if (name === "forwardRef") owner.forwards = true;
      const given = call.typeArguments;
      if (given?.length) {
        const own = name === "memo" ? given[0] : given[1];
        if (owner.type || !own || (name === "memo" && given.length > 1))
          throw cannot(`Studio does not know what the types of ${name} say.`);
        owner.type = own;
      }
      owner.call ??= call;
      outer = unwrapped(call);
    }
    const { parent } = outer;
    if (ts.isExportAssignment(parent)) return owner;
    if (!ts.isVariableDeclaration(parent) || !isCapital(parent.name)) {
      if (owner.call && isCapital(at.name)) return owner;
      continue;
    }
    const { type } = parent;
    if (!type) return owner;
    const isKnown =
      ts.isTypeReferenceNode(type) &&
      /^(FC|FunctionComponent)$/.test(lastName(type.typeName) ?? "");
    if (!isKnown || owner.call || !type.typeArguments)
      throw cannot("The type of this component is next to its name.");
    return { ...owner, type: type.typeArguments[0] };
  }
  throw cannot("Studio does not find the component of this layer.");
}

/** The name of a component, if it has one. */
function nameOf({ fn, call }: Owner) {
  if (!ts.isArrowFunction(fn) && fn.name) return fn.name.text;
  let outer = unwrapped(call ?? fn);
  while (ts.isCallExpression(outer.parent)) outer = unwrapped(outer.parent);
  const { parent } = outer;
  return ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)
    ? parent.name.text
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

/** Where a member goes: between the braces of a type, or into new ones behind it. */
type Members = {
  range: Range;
  nodes: readonly ts.TypeElement[];
  kind: "inline" | "joined" | "alias" | "interface";
};
type Target = Members | { kind: "after" };

const memberName = ({ name }: ts.TypeElement) =>
  name && (ts.isIdentifier(name) || ts.isStringLiteral(name))
    ? name.text
    : undefined;
/** What the file calls by a name, if it is a type that is written here. */
function declared(ast: ts.SourceFile, node: ts.Node, given: unknown) {
  const name = ts.isIdentifier(node) ? node.text : undefined;
  const [text] = node.getText(ast).split(/[\r\n<]/);
  const [only, ...more] = ast.statements.filter(
    (s): s is ts.InterfaceDeclaration | ts.TypeAliasDeclaration =>
      (ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)) &&
      s.name.text === name,
  );
  if (!only) {
    const isImported = ast.statements.some(
      (s) =>
        ts.isImportDeclaration(s) &&
        count(s, (n) => isNamed(n, text.split(".")[0])) > 0,
    );
    throw cannot(
      isImported && !given
        ? `${text} comes from another file, so Studio cannot see what it has.`
        : `Studio cannot tell what ${text} has.`,
    );
  }
  if (more.length) throw cannot(`The file declares ${text} more than once.`);
  if (only.typeParameters || given)
    throw cannot(`${text} takes types of its own.`);
  return only;
}
/** The names that a type of props has, all the way down. */
function namesIn(ast: ts.SourceFile, type: ts.TypeNode, depth = 0): string[] {
  const unknown = cannot("Studio cannot tell the names of all properties.");
  const own = (nodes: readonly ts.TypeElement[]) =>
    nodes.map((m) => {
      const name = memberName(m);
      if (name === undefined) throw unknown;
      return name;
    });
  if (depth > 8) throw unknown;
  if (ts.isParenthesizedTypeNode(type)) return namesIn(ast, type.type, depth);
  if (ts.isTypeLiteralNode(type)) return own(type.members);
  if (ts.isIntersectionTypeNode(type))
    return type.types.flatMap((t) => namesIn(ast, t, depth + 1));
  if (!ts.isTypeReferenceNode(type)) {
    const [text] = type.getText(ast).split(/[\r\n<]/);
    throw cannot(`Studio cannot tell what ${text} has.`);
  }
  const of = (name: ts.Node, given: unknown, deep: number): string[] => {
    const found = declared(ast, name, given);
    if (deep > 8) throw unknown;
    if (ts.isTypeAliasDeclaration(found))
      return namesIn(ast, found.type, deep + 1);
    const others = (found.heritageClauses ?? []).flatMap((h) => h.types);
    return [
      ...own(found.members),
      ...others.flatMap((t) => of(t.expression, t.typeArguments, deep + 1)),
    ];
  };
  return of(type.typeName, type.typeArguments, depth);
}
/** Where a type of props has room for another member. */
function targetOf(ast: ts.SourceFile, type: ts.TypeNode): Target {
  const literal = (node: ts.TypeLiteralNode, kind: Members["kind"]) => ({
    range: { start: node.getStart(ast), end: node.end },
    nodes: node.members,
    kind,
  });
  const part = (type: ts.TypeNode) =>
    ts.isIntersectionTypeNode(type)
      ? type.types.find((t) => ts.isTypeLiteralNode(t))
      : undefined;
  if (ts.isTypeLiteralNode(type)) return literal(type, "inline");
  const joined = part(type);
  if (joined) return literal(joined, "joined");
  if (!ts.isTypeReferenceNode(type)) return { kind: "after" };
  const own = declared(ast, type.typeName, type.typeArguments);
  const isShared =
    count(
      ast,
      (n) => isNamed(n, own.name.text) && !ts.isExportSpecifier(n.parent),
    ) > 2;
  // The others that use it stay as they are.
  if (isShared) return { kind: "after" };
  if (ts.isTypeAliasDeclaration(own)) {
    const braces = ts.isTypeLiteralNode(own.type) ? own.type : part(own.type);
    return braces ? literal(braces, "alias") : { kind: "after" };
  }
  const head = own.heritageClauses?.end ?? own.typeParameters?.end;
  const start = ast.text.indexOf("{", head ?? own.name.end);
  return {
    range: { start, end: own.end },
    nodes: own.members,
    kind: "interface",
  };
}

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
  type: Type;
  /** Its default for a line with this indentation. Without one, the code that uses it has that. */
  value?: (indent: string) => string;
  /** Whether the default needs several lines. */
  tall: boolean;
};

/** What has to change around the body of a component for it to have one more prop. */
export type Added = {
  changes: Change[];
  /** The code for its value, if that is no name of its own and has no default yet. */
  value?: string;
  /** Code that is a level deeper now. */
  deeper?: Range;
};
export function addProp(
  ast: ts.SourceFile,
  owner: Owner,
  prop: Prop,
  style: Style,
): Added {
  const source = ast.text;
  const { pad } = style;
  const { name, type, tall } = prop;
  const { fn } = owner;
  const end = hasSemicolons(ast, style) ? ";" : "";
  const [param, ...others] = fn.parameters;
  const isThis = !!param && param.name.getText(ast) === "this";
  if (isThis || others.length > (owner.forwards ? 1 : 0))
    throw cannot("This component takes more than its properties.");
  const own = nameOf(owner);
  const whole =
    param && ts.isIdentifier(param.name) ? param.name.text : undefined;
  const isKnown =
    whole !== undefined || ts.isObjectBindingPattern(param?.name ?? fn);
  if (param && (param.dotDotDotToken || !isKnown))
    throw cannot("Studio cannot add to the parameters of this component.");
  const isOwn = (e: ts.BindingElement) =>
    isNamed(e.propertyName ?? e.name, name) && !e.dotDotDotToken;
  if (whole === undefined && isNameTaken(fn, name))
    throw nameTaken(
      param &&
        ts.isObjectBindingPattern(param.name) &&
        param.name.elements.some(isOwn)
        ? `This component has ${name} already.`
        : `${name} already means something else in this component.`,
      name,
      (n) => isNameTaken(fn, n),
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
  const member = `${name}?: ${flatType(type)}`;
  /** The same on a line of its own. */
  const memberAt = (indent: string) => {
    const layout = {
      ...{ base: indent, end, newline: newlineOf(source) },
      unit: style.deeper(indent, source),
    };
    return typeBehind(`${name}?: `, type, layout, style);
  };
  const item = (indent: string) =>
    prop.value ? `${name} = ${prop.value(indent)}` : name;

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

  if (!param && !owner.call && !owner.type) {
    if (own !== undefined) {
      const isPlain = (n: ts.Node) => {
        const { parent } = n;
        return (
          ts.isJsxOpeningLikeElement(parent) ||
          ts.isJsxClosingElement(parent) ||
          ts.isExportSpecifier(parent) ||
          ts.isExportAssignment(parent) ||
          ts.isPropertyAccessExpression(parent) ||
          (ts.isCallExpression(parent) &&
            parent.arguments[0] === n &&
            lastName(parent.expression) === "memo") ||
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
      return { changes: [{ ...range, text: short }] };
    const newline = newlineOf(source);
    const inside = indent + style.deeper(indent, source);
    return {
      changes: [
        {
          ...range,
          text: `{${newline}${inside}${item(inside)}${style.comma}${newline}${indent}}: {${newline}${inside}${memberAt(inside)}${end}${newline}${indent}}`,
        },
      ],
    };
  }

  if (param?.initializer)
    throw cannot("The properties of this component have a default as a whole.");
  if (param?.type && owner.type)
    throw cannot("The type of the properties is there twice.");
  const typeNode = param?.type ?? owner.type;
  if (param && !typeNode)
    throw cannot("The properties of this component have no type.");
  const names = typeNode ? namesIn(ast, typeNode) : [];
  if (names.includes(name))
    throw nameTaken(`This component has ${name} already.`, name, (n) =>
      names.includes(n),
    );
  const target: Target = typeNode ? targetOf(ast, typeNode) : { kind: "after" };
  if (whole !== undefined) {
    const isPart = ({ parent }: ts.Node) =>
      ts.isPropertyAccessExpression(parent) ||
      (ts.isVariableDeclaration(parent) &&
        ts.isObjectBindingPattern(parent.name) &&
        parent.name.elements.every((e) => !e.dotDotDotToken));
    const uses = (n: ts.Node) =>
      isNamed(n, whole) && !isLabel(n as ts.Identifier) && n !== param.name;
    if (count(fn, (n) => uses(n) && !isPart(n)))
      throw cannot(
        `Code uses ${whole} as a whole, which would have the new property as well.`,
      );
  }

  const isBroken = ({ range, items }: List) =>
    source.slice(range.start, items[0]?.start ?? range.end).includes("\n");
  const last = target.kind === "after" ? 0 : target.nodes.length;
  const types: List | undefined =
    target.kind === "after"
      ? undefined
      : {
          range: target.range,
          items: target.nodes.map((m) => {
            const stop = /[,;]$/.test(m.getText(ast)) ? 1 : 0;
            return { start: m.getStart(ast), end: m.end - stop };
          }),
          sign: ";",
          apart: end,
          last: end,
        };
  const isPlain = ({ range }: { range: Range }) =>
    !comment.test(source.slice(range.start, range.end));
  const flat = (list: List, changes: readonly Change[]) =>
    changes.reduceRight(
      (text, c) =>
        text.slice(0, c.start - list.range.start) +
        c.text +
        text.slice(c.end - list.range.start),
      source.slice(list.range.start, list.range.end),
    );
  /** One of the lists, with lines of its own for what is in it or without. */
  const change = (
    list: List,
    textAt: (indent: string) => string,
    at: number,
    lines: boolean,
  ) => {
    const { range, items } = list;
    const indent = indentOf(source, range.start);
    const unit = style.deeper(indent, source);
    if (isBroken(list) && items.length)
      return addLine(
        source,
        list,
        textAt(indentOf(source, items[0].start)),
        at,
      );
    return lines
      ? spread(source, list, textAt(indent + unit), at, indent, unit)
      : addItem(list, textAt(""), at, pad);
  };
  /** The change of a type that does not decide about anything else. */
  const typed = (tail: string): Change[] => {
    if (!types) {
      const { end: at } = typeNode!;
      const short = ` & {${pad}${member}${pad}}`;
      if (fits(at, short, tail)) return [{ start: at, end: at, text: short }];
      const indent = indentOf(source, at);
      const line = newlineOf(source) + indent;
      const inside = indent + style.deeper(indent, source);
      const text = ` & {${newlineOf(source)}${inside}${memberAt(inside)}${end}${line}}`;
      return [{ start: at, end: at, text }];
    }
    const lines =
      target.kind === "interface"
        ? !types.items.length
        : isPlain(types) &&
          !fits(
            types.range.start,
            flat(types, addItem(types, member, last, pad)),
            tail,
          );
    return change(
      types,
      lines || isBroken(types) ? memberAt : () => member,
      last,
      lines,
    );
  };
  const isApart = target.kind === "alias" || target.kind === "interface";
  const endOf = (at: number) => afterOnLine(source, at).replace(/\r$/, "");

  const pattern =
    param && ts.isObjectBindingPattern(param.name) ? param.name : undefined;
  const elements = pattern?.elements ?? [];
  const rest = elements.findIndex((e) => e.dotDotDotToken);
  const taken: List | undefined = pattern && {
    range: { start: pattern.getStart(ast), end: pattern.end },
    items: elements.map((e) => ({ start: e.getStart(ast), end: e.end })),
    sign: ",",
    apart: ",",
    // Nothing can follow the rest.
    last: rest < 0 ? style.comma : "",
  };
  const place = rest < 0 ? elements.length : rest;
  const isOld =
    taken &&
    (isBroken(taken) ||
      (!owner.call && (isApart || (types && target.kind === "inline"))));
  if (!isOld) {
    const value = whole === undefined ? undefined : `${whole}.${name}`;
    const added = isApart ? typed(endOf(types!.range.end)) : [];
    // Only the type changes, and that is somewhere else.
    if (whole !== undefined && isApart) return { changes: added, value };
    return reprint();

    /** The parameters as a whole, the way Prettier writes them. */
    function reprint(): Added {
      const { call } = owner;
      const head = headOf(fn, ast);
      const isOdd = (p: ts.ParameterDeclaration) =>
        !!(p.initializer || p.dotDotDotToken || p.questionToken);
      if (!head || fn.parameters.some(isOdd))
        throw cannot("Studio cannot add to the parameters of this component.");
      const { start, close } = head;
      if (comment.test(source.slice(start, close)))
        throw cannot(
          "There are comments among the parameters of this component.",
        );
      const isNear = !!param?.type;
      const next: Type = {
        is: "object",
        members: [
          {
            key: name,
            name,
            optional: true,
            type,
            from: { start: 0, end: 0 },
          },
        ],
      };
      const known = typeNode && readType(typeNode, ast);
      const more = (known: Type): Type => {
        if (known.is === "object")
          return { is: "object", members: [...known.members, ...next.members] };
        const parts = known.is === "text" && known.parts;
        if (!parts) return { is: "both", of: [known, next] };
        const at = parts.findIndex((p) => p.is === "object");
        return {
          is: "both",
          of:
            at < 0
              ? [...parts, next]
              : parts.map((p, i) => (i === at ? more(p) : p)),
        };
      };
      const items = elements.map((e) => e.getText(ast));
      const base = (indent: string) => {
        const text = item(tall ? indent + unit : indent);
        const own: Taken = {
          pattern: whole ?? [
            ...items.slice(0, place),
            text,
            ...items.slice(place),
          ],
          type: !known
            ? typeNode
              ? undefined
              : next
            : !isNear
              ? undefined
              : isApart
                ? known
                : more(known),
        };
        return [
          own,
          ...others.map(
            (p): Taken => ({
              pattern: p.name.getText(ast),
              type: p.type && readType(p.type, ast),
            }),
          ),
        ];
      };
      const indent = indentOf(source, start);
      const newline = newlineOf(source);
      const unit = style.deeper(indent, source);
      const tail = tailFrom(close);
      const before = beforeOnLine(source, start);
      const print = (before: string, indent: string) =>
        parametersOf(
          before,
          base(indent),
          tail,
          { base: indent, end, unit, newline, broken: tall },
          style,
        );
      const range = { start, end: close };
      // The type between the angle brackets makes the line longer as well.
      const inner = !isApart && typeNode && !isNear ? typed("") : [];
      const longer = inner.map((c) => c.text).join("");
      if (
        longer &&
        (hasBreakIn(longer) || typeNode!.end < start - before.length)
      )
        throw cannot("There is no room for its type.");
      const near = print(before + longer.replace(/./g, "x"), indent);
      const isOpen = !near.includes("\n");
      if (longer && !isOpen) throw cannot("There is no room for its type.");
      const changes = [...added, ...inner];
      // A function with a name goes around its parameters, and an arrow below the call.
      if (isOpen || !call || !ts.isArrowFunction(fn) || !before.trim())
        return { changes: [...changes, { ...range, text: near }], value };
      const deeper = indent + unit;
      const from = fn.getStart(ast);
      const to = call.end - 1;
      const text = print(deeper + source.slice(from, start), deeper);
      return {
        changes: [
          ...changes,
          { start: from, end: from, text: newline + deeper },
          { ...range, text },
          { start: fn.end, end: to, text: style.last + newline + indent },
        ],
        value,
        deeper: { start: close, end: fn.end },
      };
    }
  }

  const { start } = taken.range;
  const indent = indentOf(source, start);
  const unit = style.deeper(indent, source);
  const inline = target.kind === "inline" && !!param?.type;
  const short = addItem(taken, item(indent), place, pad);
  const between = inline
    ? source.slice(taken.range.end, types!.range.start)
    : "";
  const oneLine =
    !tall &&
    fits(
      start,
      flat(taken, short) +
        (inline
          ? between + flat(types!, addItem(types!, member, last, pad))
          : ""),
      tailFrom(inline ? types!.range.end : taken.range.end),
    );
  const isTall = isBroken(taken) || (inline && isBroken(types!));
  const wide =
    isTall || (!oneLine && isPlain(taken) && (!inline || isPlain(types!)));
  const changes = change(
    taken,
    (inner) => item(wide ? inner : indent),
    place,
    wide,
  );
  if (inline)
    return {
      changes: [
        ...changes,
        ...change(types!, wide ? memberAt : () => member, last, wide),
      ],
    };
  const stop = types?.range.end ?? typeNode!.end;
  const isNear = !!param?.type && !isApart;
  return {
    changes: [...changes, ...typed(isNear ? tailFrom(stop) : endOf(stop))],
  };
}

/** Where the parentheses around the parameters of a function start and end. */
function headOf(fn: Component, ast: ts.SourceFile) {
  const source = ast.text;
  const [first] = fn.parameters;
  if (fn.typeParameters) return;
  const from =
    !ts.isArrowFunction(fn) && fn.name ? fn.name.end : fn.getStart(ast);
  const to =
    first?.getStart(ast) ??
    (
      fn.type ?? (ts.isArrowFunction(fn) ? fn.equalsGreaterThanToken : fn.body!)
    ).getStart(ast);
  const start = source.indexOf("(", from);
  if (start < 0 || start >= to) return;
  const close = source.indexOf(")", fn.parameters.at(-1)?.end ?? start) + 1;
  return close ? { start, close } : undefined;
}
const hasBreakIn = (text: string) => text.includes("\n");
