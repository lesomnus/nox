import ts from "typescript";
import type {
  Field,
  Part,
  Path,
  PropField,
  Value as AnyValue,
} from "../../../../tooling/catalog";
import { lastIndexOf } from "./array";
import { EditError } from "./error";
import {
  afterOnLine,
  indentOf,
  newlineOf,
  startsLine,
  type Change,
  type Range,
} from "./layout";
import { printLiteral, printNested, type Value } from "./print";
import { illFormed, inNumbers, problem, valid } from "./value";

function stringLiteral(node: ts.Node | undefined) {
  return node && ts.isStringLiteral(node) && !illFormed.test(node.text)
    ? node.text
    : undefined;
}

/** The value of an expression that is one string, number or boolean. */
export function scalar(expr: ts.Node | undefined): Value | undefined {
  if (!expr) return;
  if (ts.isNumericLiteral(expr)) return Number(expr.text);
  if (
    ts.isPrefixUnaryExpression(expr) &&
    expr.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(expr.operand)
  )
    return -Number(expr.operand.text);
  if (expr.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (expr.kind === ts.SyntaxKind.FalseKeyword) return false;
  return stringLiteral(expr);
}

const width: Field = { kind: "number", unit: "px", required: true };
/** The properties a `below` rule can have. */
const membersOf = (field: PropField): Record<string, PropField> =>
  field.kind === "breakpoints"
    ? { width, ...field.fields }
    : field.kind === "style"
      ? field.fields
      : {};
const takesTracks = (field: PropField) => "tracks" in field && !!field.tracks;
const track: PropField = { kind: "number", unit: "px", tracks: true };

/** Whether an attribute with this literal is edited part by part. */
export const isStructured = (
  field: PropField,
  node: ts.Node | undefined,
): node is ts.ArrayLiteralExpression | ts.ObjectLiteralExpression =>
  !!node &&
  (field.kind === "breakpoints"
    ? ts.isArrayLiteralExpression(node) || ts.isObjectLiteralExpression(node)
    : field.kind === "style"
      ? ts.isObjectLiteralExpression(node)
      : takesTracks(field) && ts.isArrayLiteralExpression(node));

const locked = (node: ts.Node): Part => {
  const file = node.getSourceFile();
  const start = node.getStart(file);
  return {
    locked: node.getText(file),
    line: file.getLineAndCharacterOfPosition(start).line + 1,
  };
};
const nameOf = (member: ts.ObjectLiteralElementLike) =>
  member.name &&
  (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name))
    ? member.name.text
    : undefined;

function memberPart(
  fields: Record<string, PropField>,
  member: ts.ObjectLiteralElementLike,
  siblings: readonly ts.ObjectLiteralElementLike[],
): Part {
  const name = nameOf(member);
  const field =
    name !== undefined && Object.hasOwn(fields, name)
      ? fields[name]
      : undefined;
  const lock = { ...(name !== undefined && { name }), ...locked(member) };
  if (name === undefined) return lock;
  const twice = siblings.filter((m) => nameOf(m) === name).length > 1;
  if (twice) return { ...lock, locked: "Duplicate property" };
  if (!ts.isPropertyAssignment(member)) return lock;
  const { initializer } = member;
  const value = scalar(initializer);
  if (field && valid(field, value)) return { name, value };
  if (field && isStructured(field, initializer))
    return { name, parts: partsOf(field, initializer) };
  return { name, ...locked(initializer) };
}

/** Describes a literal. Whatever code computes in it is locked by itself. */
export function partsOf(
  field: PropField,
  node: ts.ArrayLiteralExpression | ts.ObjectLiteralExpression,
): Part[] {
  const members = (object: ts.ObjectLiteralExpression) =>
    object.properties.map((member) =>
      memberPart(membersOf(field), member, [...object.properties]),
    );
  if (field.kind === "style")
    return members(node as ts.ObjectLiteralExpression);
  const items = ts.isArrayLiteralExpression(node) ? node.elements : [node];
  if (field.kind === "breakpoints")
    return items.map((item) =>
      ts.isObjectLiteralExpression(item)
        ? { parts: members(item) }
        : locked(item),
    );
  return items.map((item) => {
    const value = scalar(item);
    return valid(track, value) && typeof value !== "boolean"
      ? { value }
      : locked(item);
  });
}
export const hasLock = (part: Part): boolean =>
  part.locked !== undefined || !!part.parts?.some(hasLock);

const valueOf = (part: Part): AnyValue | undefined =>
  part.value ??
  (part.parts?.some((p) => p.name !== undefined)
    ? Object.fromEntries(part.parts.map((p) => [p.name, valueOf(p)!]))
    : part.parts?.map((p) => valueOf(p)!));

/** The value the way it is written: `10px` is a number where a property takes numbers. */
export function normal(field: PropField, value: AnyValue): AnyValue {
  if (typeof value !== "object")
    return takesTracks(field) ? value : inNumbers(field, value);
  if (field.kind !== "breakpoints" && field.kind !== "style") return value;
  if (Array.isArray(value))
    return value.map((rule) => normal(field, rule)) as AnyValue;
  const fields = membersOf(field);
  // JSON does not promise an order, so a new rule has the one of the catalog.
  const order = Object.keys(fields);
  const place = (name: string) =>
    order.includes(name) ? order.indexOf(name) : order.length;
  const members = Object.entries(value).sort(([a], [b]) => place(a) - place(b));
  return Object.fromEntries(
    members.map(([name, member]) => [
      name,
      Object.hasOwn(fields, name)
        ? normal(fields[name], member as AnyValue)
        : member,
    ]),
  ) as AnyValue;
}

/** Throws unless the property can hold the value, which may be a structure. */
export function check(field: PropField, value: AnyValue) {
  if (typeof value !== "object") {
    const found = problem(field, value);
    if (found) throw new EditError(found.code, found.message);
    return;
  }
  const refuse = () =>
    new EditError(
      "invalid_value",
      "This value is not allowed for the property.",
    );
  if (field.kind === "style") {
    if (Array.isArray(value) || !Object.keys(value).length) throw refuse();
    return checkMembers(field, value);
  }
  if (!takesTracks(field) && field.kind !== "breakpoints") throw refuse();
  if (Array.isArray(value)) {
    if (!value.length) throw refuse();
    for (const item of value) checkItem(field, item);
  } else if (field.kind === "breakpoints") checkItem(field, value);
  else throw refuse();
}
/** The same for one rule or one track. */
function checkItem(field: PropField, value: AnyValue) {
  const refuse = () =>
    new EditError(
      "invalid_value",
      "This value is not allowed for the property.",
    );
  if (field.kind !== "breakpoints") {
    if (typeof value === "object" || typeof value === "boolean") throw refuse();
    return check(track, value);
  }
  if (typeof value !== "object" || Array.isArray(value)) throw refuse();
  if (!Object.hasOwn(value, "width")) throw refuse();
  checkMembers(field, value);
}
function checkMembers(field: PropField, value: object) {
  const fields = membersOf(field);
  for (const [name, member] of Object.entries(value)) {
    if (!Object.hasOwn(fields, name))
      throw new EditError(
        "invalid_value",
        "This value is not allowed for the property.",
      );
    check(fields[name], member as AnyValue);
  }
}

const inside = (node: ts.Node): Range => ({
  start: node.getStart() + 1,
  end: node.end - 1,
});
/** Adds an item after `index - 1`, following how the items around it are laid out. */
function insertItem(
  source: string,
  list: ts.Node,
  items: readonly ts.Node[],
  index: number,
  text: string,
): Change {
  if (!items.length) {
    const { start, end } = inside(list);
    const pad = ts.isObjectLiteralExpression(list) ? " " : "";
    return { start, end, text: pad + text + pad };
  }
  const near = items[Math.max(0, index - 1)];
  const at = near.getStart();
  const gap = startsLine(source, at)
    ? newlineOf(source) + indentOf(source, at)
    : " ";
  if (!index) return { start: at, end: at, text: text + "," + gap };
  // A comment at the end of the line stays with the item it is about.
  const rest = /^(,?)([ \t]*(?:\/\/[^\r\n]*|\/\*[^\r\n]*\*\/))[ \t]*\r?$/.exec(
    afterOnLine(source, near.end),
  );
  if (!rest || gap === " ")
    return { start: near.end, end: near.end, text: "," + gap + text };
  const [, comma, comment] = rest;
  return {
    start: near.end,
    end: near.end + comma.length + comment.length,
    text: "," + comment + gap + text + comma,
  };
}
function removeItem(
  source: string,
  items: readonly ts.Node[],
  index: number,
): Change {
  const { start, end } = {
    start: items[index].getStart(),
    end: items[index].end,
  };
  const previous = items[index - 1]?.end;
  if (previous !== undefined) {
    const between = source.slice(previous, start);
    // A comment between them belongs to the item in front.
    const comment = /\/[/*]/.exec(between);
    if (!comment) return { start: previous, end, text: "" };
  }
  const next = items[index + 1]?.getStart();
  if (next !== undefined && !/\/[/*]/.test(source.slice(end, next)))
    return { start, end: next, text: "" };
  const comma = /^\s*,/.exec(source.slice(end))?.[0].length ?? 0;
  const line = afterOnLine(source, end + comma);
  // Take the line as well when nothing is left on it.
  if (startsLine(source, start) && !line.trim())
    return {
      start: start - indentOf(source, start).length,
      end: Math.min(source.length, end + comma + line.length + 1),
      text: "",
    };
  return { start, end: end + comma, text: "" };
}

const noPart = () =>
  new EditError("invalid_path", "This part of the value does not exist.");
const fromCode = () =>
  new EditError("locked_property", "This property cannot be changed.");

type Literal = ts.ArrayLiteralExpression | ts.ObjectLiteralExpression;
type Place = {
  field: PropField;
  /** The literal the last step of the path is in. */
  list: Literal;
  parts: Part[];
  /** Whether the parts are the members of a rule, which have names. */
  rule: boolean;
};

/** Follows a path up to its last step. A single rule counts as the first of a list. */
function follow(field: PropField, literal: Literal, path: Path) {
  let place: Place = {
    field,
    list: literal,
    parts: partsOf(field, literal),
    rule: field.kind === "style",
  };
  for (const step of path.slice(0, -1)) {
    const { index, node } = child(place, step);
    const part = place.parts[index];
    if (part?.locked !== undefined) throw fromCode();
    if (!part?.parts || !node) throw noPart();
    place = {
      field:
        typeof step === "string" ? membersOf(place.field)[step] : place.field,
      list: node as Literal,
      parts: part.parts,
      rule: typeof step === "number",
    };
  }
  return place;
}
function child({ field, list, parts, rule }: Place, step: string | number) {
  if (rule !== (typeof step === "string")) throw noPart();
  if (typeof step === "string") {
    if (!Object.hasOwn(membersOf(field), step)) throw noPart();
    const index = parts.findIndex((p) => p.name === step);
    const member = (list as ts.ObjectLiteralExpression).properties[index];
    return {
      index,
      node:
        member && ts.isPropertyAssignment(member)
          ? member.initializer
          : undefined,
    };
  }
  if (!Number.isInteger(step) || step < 0 || step >= parts.length)
    throw noPart();
  return {
    index: step,
    node: ts.isArrayLiteralExpression(list) ? list.elements[step] : list,
  };
}

/** Changes one part of a literal, or adds a member to a rule. */
export function setPart(
  source: string,
  field: PropField,
  literal: Literal,
  path: Path,
  value: AnyValue,
): Change | undefined {
  const place = follow(field, literal, path);
  const step = path.at(-1)!;
  const { index, node } = child(place, step);
  const fields = membersOf(place.field);
  value = normal(typeof step === "string" ? fields[step] : place.field, value);
  if (typeof step === "string") check(fields[step], value);
  else checkItem(place.field, value);
  const part = place.parts[index];
  if (!part) {
    const object = place.list as ts.ObjectLiteralExpression;
    const order = Object.keys(fields);
    // After the last member that comes before it in the catalog.
    const before = lastIndexOf(
      place.parts,
      ({ name }) =>
        name !== undefined &&
        order.includes(name) &&
        order.indexOf(name) < order.indexOf(String(step)),
    );
    const at = before < 0 ? place.parts.length : before + 1;
    return insertItem(
      source,
      object,
      object.properties,
      at,
      `${step}: ${printNested(value)}`,
    );
  }
  if (hasLock(part)) throw fromCode();
  if (JSON.stringify(valueOf(part)) === JSON.stringify(value)) return;
  const start = node!.getStart();
  const old = ts.isStringLiteral(node!)
    ? { quote: source[start], value: node.text }
    : undefined;
  return {
    start,
    end: node!.end,
    text:
      typeof value === "object" ? printNested(value) : printLiteral(value, old),
  };
}

/** Removes a member of a rule. */
export function unsetPart(
  source: string,
  field: PropField,
  literal: Literal,
  path: Path,
): Change | undefined {
  const place = follow(field, literal, path);
  const step = path.at(-1)!;
  if (typeof step !== "string") throw noPart();
  const { index } = child(place, step);
  if (index < 0) return;
  if (hasLock(place.parts[index])) throw fromCode();
  if (membersOf(place.field)[step].required)
    throw new EditError(
      "required_property",
      "This component needs the property.",
    );
  const { properties } = place.list as ts.ObjectLiteralExpression;
  return removeItem(source, properties, index);
}

/** The literal a list command is about. `member` is missing when a rule does not have it yet. */
function listAt(field: PropField, literal: Literal, path: Path) {
  if (!path.length && field.kind === "style") throw noPart();
  if (!path.length)
    return { field, list: literal, parts: partsOf(field, literal) };
  const place = follow(field, literal, path);
  const { index, node } = child(place, path.at(-1)!);
  const step = path.at(-1)!;
  const inner =
    typeof step === "string" ? membersOf(place.field)[step] : undefined;
  if (!inner || !takesTracks(inner)) throw noPart();
  if (index < 0) return { field: inner, owner: place };
  const part = place.parts[index];
  if (part.locked !== undefined) throw fromCode();
  if (!part.parts) throw noPart();
  return { field: inner, list: node as Literal, parts: part.parts };
}
const noIndex = () =>
  new EditError("invalid_index", "This position does not exist.");

export function insertPart(
  source: string,
  field: PropField,
  literal: Literal,
  path: Path,
  index: number | undefined,
  value: AnyValue,
): Change {
  const found = listAt(field, literal, path);
  value = normal(found.field, value);
  checkItem(found.field, value);
  if (!found.list) {
    if (index) throw noIndex();
    return setPart(source, field, literal, path, [value] as AnyValue)!;
  }
  const { list, parts } = found;
  const at = index ?? parts.length;
  if (!Number.isInteger(at) || at < 0 || at > parts.length) throw noIndex();
  const text = printNested(value);
  if (ts.isArrayLiteralExpression(list))
    return insertItem(source, list, list.elements, at, text);
  // One rule without an array becomes two rules with one.
  const old = list.getText();
  return {
    start: list.getStart(),
    end: list.end,
    text: at ? `[${old}, ${text}]` : `[${text}, ${old}]`,
  };
}

/** Removes a rule or a track. Without a result, the property has nothing left. */
export function removePart(
  source: string,
  field: PropField,
  literal: Literal,
  path: Path,
  index: number,
): Change | undefined {
  const { list, parts } = listAt(field, literal, path);
  if (!list) throw noPart();
  if (!Number.isInteger(index) || index < 0 || index >= parts.length)
    throw noIndex();
  if (hasLock(parts[index])) throw fromCode();
  if (parts.length > 1)
    return removeItem(
      source,
      (list as ts.ArrayLiteralExpression).elements,
      index,
    );
  return path.length ? unsetPart(source, field, literal, path) : undefined;
}

/** What a new attribute gets when a list is created by its first item. */
export function firstPart(field: PropField, value: AnyValue): AnyValue {
  value = normal(field, value);
  checkItem(field, value);
  return field.kind === "breakpoints" ? value : ([value] as AnyValue);
}
/** Whether the value equals what the literal has, and nothing in it comes from code. */
export function compare(field: PropField, literal: Literal, value: AnyValue) {
  const parts = partsOf(field, literal);
  if (parts.some(hasLock)) throw fromCode();
  const all = parts.map((p) => valueOf(p)!);
  const now =
    field.kind === "style"
      ? valueOf({ parts })
      : ts.isObjectLiteralExpression(literal)
        ? all[0]
        : all;
  return JSON.stringify(now) === JSON.stringify(value);
}
