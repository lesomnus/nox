import ts from "typescript";
import { EditError } from "./error";

export type Element = ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment;
/** An element that can hold others. */
export type Pair = ts.JsxElement | ts.JsxFragment;
export const closingOf = (node: Pair) =>
  ts.isJsxFragment(node) ? node.closingFragment : node.closingElement;
export type Change = { start: number; end: number; text: string };
/**
 * `locate` maps the start of an element to its new position, or to nothing
 * when the edit removed it.
 */
export type Edited = {
  source: string;
  locate: (at: number) => number | undefined;
  /** The start of an element that stays the same node under another name. */
  renamed?: number;
};

export const unchanged = (source: string): Edited => ({
  source,
  locate: (at) => at,
});

/** Changes never overlap. */
export function applyChanges(source: string, changes: Change[]): Edited {
  const ordered = [...changes].sort((a, b) => a.start - b.start);
  let result = "";
  let end = 0;
  for (const change of ordered) {
    result += source.slice(end, change.start) + change.text;
    end = change.end;
  }
  return {
    source: result + source.slice(end),
    locate(at) {
      let to = at;
      for (const { start, end, text } of ordered) {
        if (start <= at && at < end) return undefined;
        if (end <= at) to += text.length - (end - start);
      }
      return to;
    },
  };
}

export const isElement = (node: ts.Node): node is Element =>
  ts.isJsxElement(node) ||
  ts.isJsxSelfClosingElement(node) ||
  ts.isJsxFragment(node);

/** Whether an element can have something between its tags. */
export const isPair = (node: ts.Node): node is Pair =>
  ts.isJsxElement(node) || ts.isJsxFragment(node);

const isBlank = (text: string) => !text.trim();
export const newlineOf = (source: string) =>
  source.includes("\r\n") ? "\r\n" : "\n";
export const stepOf = (indent: string) => (indent.includes("\t") ? "\t" : "  ");
const beforeOnLine = (source: string, at: number) =>
  source.slice(source.lastIndexOf("\n", at - 1) + 1, at);
export const afterOnLine = (source: string, at: number) => {
  const end = source.indexOf("\n", at);
  return source.slice(at, end < 0 ? source.length : end);
};
export const indentOf = (source: string, at: number) =>
  /^[ \t]*/.exec(beforeOnLine(source, at))![0];
export const startsLine = (source: string, at: number) =>
  isBlank(beforeOnLine(source, at));

export type Range = { start: number; end: number };
/** The element has its lines to itself. */
export const isBlock = (source: string, { start, end }: Range) =>
  startsLine(source, start) && isBlank(afterOnLine(source, end));

export type Placement = {
  at: number;
  indent: string;
  before: string;
  after: string;
};
/** Where an element becomes the `index`th one of a container, or the last. */
export function place(source: string, parent: Pair, index?: number): Placement {
  const elements = parent.children.filter(isElement);
  if (
    index !== undefined &&
    !(Number.isInteger(index) && index >= 0 && index <= elements.length)
  )
    throw new EditError("invalid_index", "This position does not exist.");
  const newline = newlineOf(source);
  const next = index === undefined ? undefined : elements[index];
  const at = (next ?? closingOf(parent)).getStart();
  const indent = indentOf(source, at);
  if (!startsLine(source, at)) {
    const outer = { start: parent.getStart(), end: parent.end };
    if (parent.children.length || !isBlock(source, outer))
      return { at, indent, before: "", after: "" };
    // Open up an empty element that has its line to itself.
    const inner = indent + stepOf(indent);
    return {
      at,
      indent: inner,
      before: newline + inner,
      after: newline + indent,
    };
  }
  if (next) return { at, indent, before: "", after: newline + indent };
  // Line up with the last element, or start one level deeper than the closing tag.
  const last = elements.at(-1)?.getStart();
  const sibling =
    last !== undefined && startsLine(source, last)
      ? indentOf(source, last)
      : "";
  const inner =
    sibling.length > indent.length && sibling.startsWith(indent)
      ? sibling
      : indent + stepOf(indent);
  return {
    at,
    indent: inner,
    before: inner.slice(indent.length),
    after: newline + indent,
  };
}

export const insertion = (
  { at, before, after }: Placement,
  text: string,
): Change => ({ start: at, end: at, text: before + text + after });

/**
 * Move the lines after the first to another indentation. `verbatim` holds
 * strings and templates, whose line breaks are part of the value.
 */
export function reindent(
  source: string,
  { start, end }: Range,
  to: string,
  verbatim: readonly Range[],
) {
  const from = indentOf(source, start);
  const changes: Change[] = [];
  if (from === to) return changes;
  for (
    let at = source.indexOf("\n", start);
    at >= 0 && at < end;
    at = source.indexOf("\n", at + 1)
  ) {
    if (verbatim.some((r) => r.start <= at && at < r.end)) continue;
    const line = at + 1;
    if (!source.startsWith(from, line) || isBlank(afterOnLine(source, line)))
      continue;
    changes.push({ start: line, end: line + from.length, text: to });
  }
  return changes;
}

export function removal(source: string, range: Range): Change {
  const { start, end } = range;
  const before = beforeOnLine(source, start);
  const after = afterOnLine(source, end);
  if (isBlock(source, range))
    return {
      start: start - before.length,
      end: Math.min(source.length, end + after.length + 1),
      text: "",
    };
  // Blanks at the start and the end of a line mean nothing in JSX.
  const leading = isBlank(after) ? /[ \t]*$/.exec(before)![0].length : 0;
  const trailing = isBlank(before) ? /^[ \t]*/.exec(after)![0].length : 0;
  return { start: start - leading, end: end + trailing, text: "" };
}

/** `renamed` are changes inside the copy. */
export function copy(
  source: string,
  range: Range,
  renamed: readonly Change[] = [],
): Change {
  const { start, end } = range;
  const text = applyChanges(
    source.slice(start, end),
    renamed.map((c) => ({
      ...c,
      start: c.start - start,
      end: c.end - start,
    })),
  ).source;
  const gap = isBlock(source, range)
    ? newlineOf(source) + indentOf(source, start)
    : "";
  return { start: end, end, text: gap + text };
}

/** Move an element to a place outside itself, following the indentation there. */
export function relocate(
  source: string,
  range: Range,
  target: Placement,
  verbatim: readonly Range[],
): Edited {
  const inner = applyChanges(
    source,
    reindent(source, range, target.indent, verbatim),
  );
  const grown = inner.source.length - source.length;
  const text = inner.source.slice(range.start, range.end + grown);
  const cut = removal(source, range);
  const edited = applyChanges(source, [cut, insertion(target, text)]);
  const start =
    target.at +
    target.before.length -
    (cut.start < target.at ? cut.end - cut.start : 0);
  return {
    source: edited.source,
    locate: (at) =>
      range.start <= at && at < range.end
        ? start + inner.locate(at)! - range.start
        : edited.locate(at),
  };
}

/** Put an element between an opening and a closing tag. */
export function surround(
  source: string,
  range: Range,
  open: string,
  close: string,
  verbatim: readonly Range[],
): Change[] {
  const { start, end } = range;
  if (!isBlock(source, range))
    return [
      { start, end: start, text: open },
      { start: end, end, text: close },
    ];
  const newline = newlineOf(source);
  const indent = indentOf(source, start);
  const inner = indent + stepOf(indent);
  return [
    { start, end: start, text: open + newline + inner },
    ...reindent(source, range, inner, verbatim),
    { start: end, end, text: newline + indent + close },
  ];
}
