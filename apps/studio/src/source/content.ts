import ts from "typescript";
import type { WireProperty } from "../../../../tooling/catalog";
import { isElement, type Change, type Element, type Range } from "./layout";
import { printExpression, printLiteral } from "./print";
import { scalar } from "./literal";
import type { Style } from "./style";
import { excerpt, rewriteText, textOf } from "./text";

/** A child that says something. White space and comments between the others do not. */
type Piece = { node: ts.JsxChild } & (
  | { kind: "text"; value: string }
  /** `{"text"}` */
  | { kind: "string"; value: string; expr: ts.StringLiteral }
  | { kind: "code" }
  /** An element, or code with elements in it. */
  | { kind: "layers" }
);

const hasElement = (node: ts.Node): boolean =>
  isElement(node) || (ts.forEachChild(node, hasElement) ?? false);

function pieces(node: ts.JsxElement): Piece[] {
  return node.children.flatMap((node): Piece[] => {
    if (ts.isJsxText(node)) {
      const value = textOf(node.getFullText());
      if (value === undefined) return [{ kind: "code", node }];
      return value ? [{ kind: "text", node, value }] : [];
    }
    if (!ts.isJsxExpression(node)) return [{ kind: "layers", node }];
    const { expression: expr } = node;
    if (!expr) return [];
    const value = ts.isStringLiteral(expr) ? scalar(expr) : undefined;
    if (typeof value === "string" && ts.isStringLiteral(expr))
      return [{ kind: "string", node, value, expr }];
    return [{ kind: hasElement(expr) ? "layers" : "code", node }];
  });
}

const inner = (node: ts.JsxElement): Range => ({
  start: node.openingElement.end,
  end: node.closingElement.getStart(),
});
const isWritten = (piece: Piece) =>
  (piece.kind === "text" || piece.kind === "string") && !!piece.value.trim();

export type Content = {
  fields: WireProperty[];
  /** The text that tells the layer from others. */
  label?: string;
};
/**
 * The text between the tags as `content`. Text next to expressions or elements
 * is locked as a whole, and its literal parts are `content.0` and so on.
 * `only` says that the component holds nothing but text and small elements.
 * Children that are layers by themselves are not repeated as text.
 */
export function contentOf(
  source: string,
  node: Element,
  only: boolean,
  isLayer: (node: Element) => boolean,
  lineOf: (at: number) => number,
): Content {
  const nothing = { fields: [] };
  if (!ts.isJsxElement(node)) return nothing;
  const range = inner(node);
  const all = pieces(node);
  if (!all.length)
    return only && !/\S/.test(source.slice(range.start, range.end))
      ? { fields: [{ kind: "text", name: "content", value: "" }] }
      : nothing;
  const [first] = all;
  if (all.length === 1 && (first.kind === "text" || first.kind === "string"))
    return first.value.trim() || first.kind === "string"
      ? {
          fields: [{ kind: "text", name: "content", value: first.value }],
          label: first.value,
        }
      : nothing;
  const layers = all.filter(({ node }) => isElement(node) && isLayer(node));
  if (
    layers.length === all.length ||
    (!only && !all.some((p) => isWritten(p) || p.kind === "code"))
  )
    return nothing;
  const lock = (range: Range) => {
    const text = source.slice(range.start, range.end);
    const blank = /^\s*/.exec(text)![0].length;
    return { locked: excerpt(text), line: lineOf(range.start + blank) };
  };
  const fields: WireProperty[] = [
    { kind: "text", name: "content", ...lock(range) },
  ];
  // A space between elements is no place, but it counts for the names.
  let spaces = 0;
  if (all.length > 1 && all.some(isWritten))
    all.forEach((piece, i) => {
      const name = `content.${i}`;
      if (isWritten(piece) && "value" in piece)
        fields.push({
          kind: "text",
          name,
          value: piece.value,
          ...(spaces && { place: i - spaces }),
        });
      else if (piece.kind === "text" && !piece.node.getFullText().trim())
        spaces++;
      else if (!("value" in piece))
        fields.push({
          kind: "text",
          name,
          ...lock({ start: piece.node.getFullStart(), end: piece.node.end }),
        });
    });
  // The source of other layers says little about this one.
  const label =
    layers.length ||
    all.some((p) => p.kind === "layers" && ts.isJsxExpression(p.node))
      ? fields.find((f) => f.value !== undefined)?.value
      : fields[0].locked;
  return { fields, ...(typeof label === "string" && { label }) };
}

/** Replaces the text of a content field that is not locked. */
export function changeContent(
  source: string,
  node: ts.JsxElement,
  name: string,
  value: string,
  style: Style,
): Change {
  const all = pieces(node);
  const range = inner(node);
  const element = { start: node.getStart(), end: node.end };
  if (!all.length)
    return {
      ...range,
      text: value.trim()
        ? rewriteText(source, range, value, style, element)
        : printExpression(value),
    };
  const sole = name === "content";
  const piece = all[sole ? 0 : Number(name.slice("content.".length))];
  if (piece.kind === "string") {
    const start = piece.expr.getStart();
    return {
      start,
      end: piece.expr.end,
      text: printLiteral(value, { quote: source[start], value: piece.value }),
    };
  }
  const text = { start: piece.node.getFullStart(), end: piece.node.end };
  // A comment next to the text is not white space, so the text is not alone.
  const alone = sole && node.children.length === 1;
  return {
    ...text,
    text: rewriteText(source, text, value, style, alone ? element : undefined),
  };
}

/** The text that is all an element has, as it is in the source, and what stands for it. */
export function soleText(node: Element): Range | undefined {
  if (!ts.isJsxElement(node)) return;
  const [piece, ...others] = pieces(node);
  if (!piece || others.length) return;
  if (piece.kind === "string" || piece.kind === "text")
    return { start: piece.node.getFullStart(), end: piece.node.end };
}
