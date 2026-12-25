import ts from "typescript";
import { lastOf } from "./array";
import { type Value as AnyValue } from "../../../../tooling/catalog";
import {
  afterOnLine,
  indentOf,
  newlineOf,
  startsLine,
  type Change,
} from "./layout";
import { printAttribute, printLiteral, printNested, type Value } from "./print";
import { scalar } from "./literal";
import { attributeOf, rewriteAttribute } from "./text";

export const attributeName = (attr: ts.JsxAttributeLike) =>
  ts.isJsxAttribute(attr) ? attr.name.getText() : undefined;
export const attributesNamed = (tag: ts.JsxOpeningLikeElement, name: string) =>
  tag.attributes.properties.filter(
    (a): a is ts.JsxAttribute => attributeName(a) === name,
  );

/** The expression in braces that an attribute has as its value. */
export function expressionOf(attr: ts.JsxAttribute) {
  const init = attr.initializer;
  return init && ts.isJsxExpression(init) ? init.expression : undefined;
}

const printNew = (name: string, value: AnyValue) =>
  value === true
    ? name
    : typeof value === "object"
      ? `${name}={${printNested(value)}}`
      : `${name}=${printAttribute(value)}`;

/**
 * Adds an attribute after the last one that `order` puts in front of it, or
 * else in front of the first one that comes later. It gets a line of its own
 * when its neighbor has one. A line may become too long: moving the other
 * attributes to new lines is left to the formatter.
 */
export function addAttribute(
  source: string,
  tag: ts.JsxOpeningLikeElement,
  name: string,
  value: AnyValue,
  order: readonly string[],
): Change {
  const text = printNew(name, value);
  const attrs = tag.attributes.properties;
  if (!attrs.length) {
    const at = tag.attributes.end;
    return { start: at, end: at, text: " " + text };
  }
  const own = order.indexOf(name);
  const place = (attr: ts.JsxAttributeLike) =>
    order.indexOf(attributeName(attr) ?? "");
  const previous = lastOf(attrs, (a) => place(a) >= 0 && place(a) < own);
  const next = previous ? undefined : attrs.find((a) => place(a) > own);
  const near = previous ?? next ?? attrs.at(-1)!;
  const at = near.getStart();
  const line = startsLine(source, at)
    ? newlineOf(source) + indentOf(source, at)
    : undefined;
  if (next) return { start: at, end: at, text: text + (line ?? " ") };
  const rest = afterOnLine(source, near.end).replace(/\r$/, "");
  // A comment at the end of the line stays with the attribute it is about.
  const comment = /^[ \t]*(\/\/.*|\/\*((?!\*\/).)*\*\/[ \t]*)$/.test(rest);
  const end = near.end + (line && comment ? rest.length : 0);
  return { start: end, end, text: (line ?? " ") + text };
}

/** Replaces the value of an attribute that has a literal. */
export function changeAttribute(
  source: string,
  attr: ts.JsxAttribute,
  value: AnyValue,
): Change {
  const init = attr.initializer;
  const expr = expressionOf(attr);
  if (typeof value === "object") {
    const text = `{${printNested(value)}}`;
    if (!init) return { start: attr.end, end: attr.end, text: "=" + text };
    return expr
      ? { start: expr.getStart(), end: expr.end, text: printNested(value) }
      : { start: init.getStart(), end: init.end, text };
  }
  if (!init)
    return {
      start: attr.end,
      end: attr.end,
      text: "=" + printAttribute(value),
    };
  const start = init.getStart();
  if (!expr) {
    const quote = source[start];
    const raw = source.slice(start + 1, init.end - 1);
    const kept =
      typeof value === "string" && attributeOf(raw) !== raw
        ? rewriteAttribute(raw, value, quote)
        : undefined;
    return {
      start,
      end: init.end,
      text:
        kept === undefined
          ? printAttribute(value, quote)
          : quote + kept + quote,
    };
  }
  const from = expr.getStart();
  if (ts.isStringLiteral(expr))
    return {
      start: from,
      end: expr.end,
      text: printLiteral(value, source[from]),
    };
  // Drop the braces around a literal, unless they also hold a comment.
  const alone =
    !source.slice(start + 1, from).trim() &&
    !source.slice(expr.end, init.end - 1).trim();
  if (alone && value === true)
    return { start: attr.name.end, end: attr.end, text: "" };
  return alone && typeof value === "string"
    ? { start, end: init.end, text: printAttribute(value) }
    : { start: from, end: expr.end, text: printLiteral(value as Value) };
}

/** The value of an attribute that is one string, number or boolean. */
export function literalOf(attr: ts.JsxAttribute) {
  const init = attr.initializer;
  if (!init) return true;
  if (ts.isStringLiteral(init)) return attributeOf(init.getText().slice(1, -1));
  return scalar(expressionOf(attr));
}
