import ts from "typescript";
import { memberOf as restOf } from "../../../../tooling/catalog/fields";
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
import { printLiteral, printName, printNested, type Value } from "./print";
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
    : field.kind === "style" || field.kind === "object"
      ? field.fields
      : {};
/** The property with a name in a `below` rule, a style or an object. */
const memberOf = (field: PropField, name: string): PropField | undefined => {
  const fields = membersOf(field);
  return Object.hasOwn(fields, name) ? fields[name] : restOf(field, name);
};
/** One of several objects, once the member that tells them apart has one of its values. */
function resolved(field: PropField, now: AnyValue | undefined): PropField {
  if (field.kind !== "object" || !field.variants) return field;
  const own = field.variants.cases.find((c) => c.value === now);
  return own
    ? { kind: "object", fields: own.fields, partial: own.partial }
    : field;
}
/** The same for a value of the property, or for what a file has. */
const resolvedFor = (field: PropField, value: object) => {
  const by = field.kind === "object" ? field.variants?.by : undefined;
  return by !== undefined && Object.hasOwn(value, by)
    ? resolved(field, (value as Record<string, AnyValue>)[by])
    : field;
};
const resolvedAt = (field: PropField, parts: readonly Part[]) => {
  const by = field.kind === "object" ? field.variants?.by : undefined;
  return by === undefined
    ? field
    : resolved(field, parts.find((p) => p.name === by)?.value);
};
const takesTracks = (field: PropField) => "tracks" in field && !!field.tracks;
const track: PropField = { kind: "number", unit: "px", tracks: true };

/** What a step leads to. A rule has the properties of its list. */
const within = (field: PropField, step: string | number) => {
  if (typeof step === "string") return memberOf(field, step);
  return field.kind === "list"
    ? field.item
    : field.kind === "breakpoints"
      ? field
      : track;
};
/** Whether the parts of a literal have names, unlike the items of a list. */
const isNamed = (field: PropField, rule = false) =>
  field.kind === "style" ||
  field.kind === "object" ||
  (field.kind === "breakpoints" && rule);

/** Whether an attribute with this literal is edited part by part. */
export const isStructured = (
  field: PropField,
  node: ts.Node | undefined,
): node is ts.ArrayLiteralExpression | ts.ObjectLiteralExpression =>
  !!node &&
  (field.kind === "breakpoints"
    ? ts.isArrayLiteralExpression(node) || ts.isObjectLiteralExpression(node)
    : field.kind === "style" || field.kind === "object"
      ? ts.isObjectLiteralExpression(node)
      : (field.kind === "list" || takesTracks(field)) &&
        ts.isArrayLiteralExpression(node));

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
  of: PropField,
  member: ts.ObjectLiteralElementLike,
  siblings: readonly ts.ObjectLiteralElementLike[],
): Part {
  const name = nameOf(member);
  const field = name === undefined ? undefined : memberOf(of, name);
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
  const members = (object: ts.ObjectLiteralExpression) => {
    const all = [...object.properties];
    const read = (field: PropField) =>
      all.map((member) => memberPart(field, member, all));
    const parts = read(field);
    const own = resolvedAt(field, parts);
    // A member of another variant is still a value that can go away.
    return own === field
      ? parts
      : read(own).map((part, i) =>
          part.name !== undefined && memberOf(own, part.name) ? part : parts[i],
        );
  };
  if (isNamed(field)) return members(node as ts.ObjectLiteralExpression);
  const items = ts.isArrayLiteralExpression(node) ? node.elements : [node];
  if (field.kind === "breakpoints")
    return items.map((item) =>
      ts.isObjectLiteralExpression(item)
        ? { parts: members(item) }
        : locked(item),
    );
  if (field.kind === "list")
    return items.map((item) => {
      const value = scalar(item);
      return valid(field.item, value)
        ? { value }
        : isStructured(field.item, item)
          ? { parts: partsOf(field.item, item) }
          : locked(item);
    });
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
  if (field.kind === "list")
    return Array.isArray(value)
      ? (value.map((item) => normal(field.item, item)) as AnyValue)
      : value;
  if (field.kind !== "breakpoints" && !isNamed(field)) return value;
  if (Array.isArray(value))
    return value.map((rule) => normal(field, rule)) as AnyValue;
  const own = resolvedFor(field, value);
  // JSON does not promise an order, so a new rule has the one of the catalog.
  const order = Object.keys(membersOf(own));
  const place = (name: string) =>
    order.includes(name) ? order.indexOf(name) : order.length;
  const members = Object.entries(value).sort(([a], [b]) => place(a) - place(b));
  return Object.fromEntries(
    members.map(([name, member]) => {
      const spec = memberOf(own, name);
      return [name, spec ? normal(spec, member as AnyValue) : member];
    }),
  ) as AnyValue;
}

const normalItem = (field: PropField, value: AnyValue) =>
  normal(field.kind === "list" ? field.item : field, value);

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
  if (field.kind === "object") {
    if (Array.isArray(value)) throw refuse();
    const own = resolvedFor(field, value);
    // Without a variant it is none of the objects that the property takes.
    if (own.kind !== "object" || own.variants) throw refuse();
    field = own;
    // Only code can give a part of it.
    if (field.partial) throw refuse();
    for (const [name, { required }] of Object.entries(field.fields))
      if (required && !Object.hasOwn(value, name)) throw refuse();
    return checkMembers(field, value);
  }
  if (field.kind === "list") {
    if (!Array.isArray(value)) throw refuse();
    for (const item of value) check(field.item, item as AnyValue);
    return;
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
  if (field.kind === "list") return check(field.item, value);
  if (field.kind !== "breakpoints") {
    if (typeof value === "object" || typeof value === "boolean") throw refuse();
    return check(track, value);
  }
  if (typeof value !== "object" || Array.isArray(value)) throw refuse();
  if (!Object.hasOwn(value, "width")) throw refuse();
  checkMembers(field, value);
}
function checkMembers(field: PropField, value: object) {
  for (const [name, member] of Object.entries(value)) {
    const spec = memberOf(field, name);
    if (!spec)
      throw new EditError(
        "invalid_value",
        "This value is not allowed for the property.",
      );
    check(spec, member as AnyValue);
  }
}

const inside = (node: ts.Node): Range => ({
  start: node.getStart() + 1,
  end: node.end - 1,
});
/** The comma and the comment that end the line of an item. */
function trailing(source: string, end: number) {
  const [, comma = "", comment = ""] =
    /^(,?)([ \t]*(?:\/\/[^\r\n]*|\/\*[^\r\n]*\*\/))[ \t]*\r?$/.exec(
      afterOnLine(source, end),
    ) ?? [];
  return { comma, comment };
}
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
  const { comma, comment } = trailing(source, near.end);
  if (!comment || gap === " ")
    return { start: near.end, end: near.end, text: "," + gap + text };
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
  // Nothing is left between the brackets.
  if (items.length === 1) {
    const all = inside(items[0].parent);
    if (!/\/[/*]/.test(source.slice(all.start, items[0].getStart())))
      if (!/\/[/*]/.test(source.slice(items[0].end, all.end)))
        return { ...all, text: "" };
  }
  const { start, end } = {
    start: items[index].getStart(),
    end: items[index].end,
  };
  const { comment } = trailing(source, end);
  // A comment at the end of the line goes with the item it is about.
  if (comment && startsLine(source, start))
    return {
      start: start - indentOf(source, start).length,
      end: Math.min(source.length, end + afterOnLine(source, end).length + 1),
      text: "",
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
  /** Of several objects the one that is there. */
  field: PropField;
  /** All of them. */
  whole: PropField;
  /** The literal the last step of the path is in. */
  list: Literal;
  parts: Part[];
  /** Whether the parts are the members of a rule, which have names. */
  rule: boolean;
};

/** Follows a path up to its last step. A single rule counts as the first of a list. */
function follow(field: PropField, literal: Literal, path: Path) {
  const parts = partsOf(field, literal);
  let place: Place = {
    field: resolvedAt(field, parts),
    whole: field,
    list: literal,
    parts,
    rule: isNamed(field),
  };
  for (const step of path.slice(0, -1)) {
    const { index, node } = child(place, step);
    const part = place.parts[index];
    if (part?.locked !== undefined) throw fromCode();
    if (!part?.parts || !node) throw noPart();
    const inner = within(place.field, step);
    if (!inner) throw noPart();
    place = {
      field: resolvedAt(inner, part.parts),
      whole: inner,
      list: node as Literal,
      parts: part.parts,
      rule: isNamed(inner, typeof step === "number"),
    };
  }
  return place;
}
function child({ whole, field, ...place }: Place, step: string | number) {
  const { list, parts, rule } = place;
  if (rule !== (typeof step === "string")) throw noPart();
  if (typeof step === "string") {
    if (![field, whole].some((f) => memberOf(f, step))) throw noPart();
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

/**
 * Throws unless an object is still one of those that the property takes once the member that tells
 * them apart has another value.
 */
function checkTurn({ whole, parts }: Place, by: string, value: AnyValue) {
  const own = resolved(whole, value);
  const refuse = () =>
    new EditError(
      "invalid_value",
      "This value is not allowed for the property.",
    );
  if (own.kind !== "object" || own === whole) throw refuse();
  const others = parts.filter((p) => p.name !== by);
  // Nobody knows whether code fits.
  if (others.some(hasLock)) throw fromCode();
  for (const part of others) {
    if (!Object.hasOwn(own.fields, part.name!)) throw refuse();
    check(own.fields[part.name!], valueOf(part)!);
  }
  for (const [name, { required }] of Object.entries(own.fields))
    if (required && name !== by && !others.some((p) => p.name === name))
      throw refuse();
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
  const { whole } = place;
  const turns =
    whole.kind === "object" && whole.variants && whole.variants.by === step;
  const target = turns ? whole : place.field;
  const spec = typeof step === "string" ? memberOf(target, step) : undefined;
  // It is a member of another variant.
  if (typeof step === "string" && !spec) throw noPart();
  value = spec ? normal(spec, value) : normalItem(place.field, value);
  if (spec) check(spec, value);
  else checkItem(place.field, value);
  if (turns && value !== place.parts[index]?.value)
    checkTurn(place, String(step), value);
  const part = place.parts[index];
  if (!part) {
    const object = place.list as ts.ObjectLiteralExpression;
    const order = Object.keys(membersOf(target));
    // After the last member that comes before it in the catalog.
    const before = lastIndexOf(
      place.parts,
      ({ name }) =>
        name !== undefined &&
        order.includes(name) &&
        order.indexOf(name) < order.indexOf(String(step)),
    );
    // Where any name can be, the order is up to whoever writes them.
    const isFree = target.kind === "object" && target.rest;
    const at = before < 0 || isFree ? place.parts.length : before + 1;
    return insertItem(
      source,
      object,
      object.properties,
      at,
      `${printName(String(step))}: ${printNested(value)}`,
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
  // One of another variant is not needed.
  if (membersOf(place.field)[step]?.required)
    throw new EditError(
      "required_property",
      "This component needs the property.",
    );
  const { properties } = place.list as ts.ObjectLiteralExpression;
  return removeItem(source, properties, index);
}

/** The literal a list command is about. `member` is missing when a rule does not have it yet. */
function listAt(field: PropField, literal: Literal, path: Path) {
  if (!path.length && isNamed(field)) throw noPart();
  if (!path.length)
    return { field, list: literal, parts: partsOf(field, literal) };
  const place = follow(field, literal, path);
  const { index, node } = child(place, path.at(-1)!);
  const step = path.at(-1)!;
  const inner =
    typeof step === "string" || place.field.kind === "list"
      ? within(place.field, step)
      : undefined;
  if (!inner || !(takesTracks(inner) || inner.kind === "list")) throw noPart();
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
  value = normalItem(found.field, value);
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
  const { field: own, list, parts } = listAt(field, literal, path);
  if (!list) throw noPart();
  if (!Number.isInteger(index) || index < 0 || index >= parts.length)
    throw noIndex();
  if (hasLock(parts[index])) throw fromCode();
  if (parts.length > 1 || own.kind === "list")
    return removeItem(
      source,
      (list as ts.ArrayLiteralExpression).elements,
      index,
    );
  return path.length ? unsetPart(source, field, literal, path) : undefined;
}

/** Puts an item of a list at another index. What code computes in it comes along. */
export function movePart(
  source: string,
  field: PropField,
  literal: Literal,
  path: Path,
  index: number,
  to: number,
): Change | undefined {
  const { list } = listAt(field, literal, path);
  if (!list || !ts.isArrayLiteralExpression(list)) throw noPart();
  const { elements } = list;
  for (const at of [index, to])
    if (!Number.isInteger(at) || at < 0 || at >= elements.length)
      throw noIndex();
  if (index === to) return;
  const [first, last] = [Math.min(index, to), Math.max(index, to)];
  const places = elements.slice(first, last + 1).map((item) => {
    const start = item.getStart();
    // The comment goes with the item, and the comma does not.
    const comma = source[item.end] === "," ? "," : "";
    const { comment } = startsLine(source, start)
      ? trailing(source, item.end)
      : { comment: "" };
    const end = item.end + comma.length + comment.length;
    return { start, end, comma, comment, text: item.getText() };
  });
  const texts = places.map(({ text, comment }) => ({ text, comment }));
  if (index < to) texts.push(texts.shift()!);
  else texts.unshift(texts.pop()!);
  // The commas and line breaks stay where they are.
  const text = places.map((place, i) => {
    const next = places[i + 1];
    const gap = next ? source.slice(place.end, next.start) : "";
    return texts[i].text + place.comma + texts[i].comment + gap;
  });
  return {
    start: places[0].start,
    end: places.at(-1)!.end,
    text: text.join(""),
  };
}

/** What a new attribute gets when a list is created by its first item. */
export function firstPart(field: PropField, value: AnyValue): AnyValue {
  value = normalItem(field, value);
  checkItem(field, value);
  return field.kind === "breakpoints" ? value : ([value] as AnyValue);
}
/** Whether the value equals what the literal has, and nothing in it comes from code. */
export function compare(field: PropField, literal: Literal, value: AnyValue) {
  const parts = partsOf(field, literal);
  if (parts.some(hasLock)) throw fromCode();
  const all = parts.map((p) => valueOf(p)!);
  const now = isNamed(field)
    ? valueOf({ parts })
    : ts.isObjectLiteralExpression(literal)
      ? all[0]
      : all;
  return JSON.stringify(now) === JSON.stringify(value);
}
