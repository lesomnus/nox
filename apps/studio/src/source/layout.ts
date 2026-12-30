import ts from "typescript";
import { EditError } from "./error";
import type { Style } from "./style";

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
  /** The old starts of the elements whose layout the edit may have changed. */
  touched?: readonly number[];
  /** Where the new source has text that an edit wrote, or no longer has some. */
  written?: readonly Range[];
  /** The elements that start here are new. */
  fresh?: Range;
  /** New elements in other places. */
  added?: readonly number[];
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
  const written: Range[] = [];
  for (const change of ordered) {
    result += source.slice(end, change.start);
    const start = result.length;
    result += change.text;
    written.push({ start, end: result.length });
    end = change.end;
  }
  return {
    source: result + source.slice(end),
    written,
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
/** What a file indents by, where there is no line to look at. */
export const unitOf = (source: string) =>
  /^\t/m.test(source)
    ? "\t"
    : (/^ {2,8}(?=[^ *\r\n])/m.exec(source)?.[0] ?? "  ");
export const beforeOnLine = (source: string, at: number) =>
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

/**
 * The `{""}` that is all an element has. That is what a text leaves that was emptied, and it says
 * nothing, so what comes into the element takes its place.
 */
function emptiedIn(source: string, node: Pair): Range | undefined {
  const start = ts.isJsxFragment(node)
    ? node.openingFragment.end
    : node.openingElement.end;
  const inner = source.slice(start, closingOf(node).getStart());
  const [, before, text, after] =
    /^(\s*)(\{""\}|\{''\})(\s*)$/.exec(inner) ?? [];
  const isGap = (space: string) => !space || space.includes("\n");
  if (!text || !isGap(before) || !isGap(after)) return;
  const at = start + before.length;
  return { start: at, end: at + text.length };
}
export type Placement = {
  start: number;
  /** After `start` when the element had no closing tag. */
  end: number;
  indent: string;
  before: string;
  after: string;
};
/**
 * Where an element becomes the `index`th child of a container, or the last.
 * `children` are the elements and the braces around code that count as one.
 */
export function place(
  source: string,
  parent: Element,
  children: readonly Range[],
  index: number | undefined,
  style: Style,
): Placement {
  if (
    index !== undefined &&
    !(Number.isInteger(index) && index >= 0 && index <= children.length)
  )
    throw new EditError("invalid_index", "This position does not exist.");
  const newline = newlineOf(source);
  const outer = { start: parent.getStart(), end: parent.end };
  if (!isPair(parent)) {
    // `<Stack />` gets a closing tag.
    const head = source.slice(outer.start, outer.end - 2).trimEnd();
    const start = outer.start + head.length;
    const indent = indentOf(source, outer.start);
    const inner = indent + style.step(indent);
    const block = isBlock(source, outer);
    // The tag of a line comment has a line of its own.
    const open = source.slice(start, outer.end - 2).includes("\n")
      ? newline + indentOf(source, outer.end - 2) + ">"
      : ">";
    return {
      start,
      end: outer.end,
      indent: block ? inner : indent,
      before: open + (block ? newline + inner : ""),
      after: `${block ? newline + indent : ""}</${parent.tagName.getText()}>`,
    };
  }
  const emptied = emptiedIn(source, parent);
  if (emptied) {
    const indent = indentOf(source, emptied.start);
    const inner = indent + style.step(indent);
    const block = isBlock(source, outer) && !startsLine(source, emptied.start);
    return {
      ...emptied,
      indent: block ? inner : indent,
      before: block ? newline + inner : "",
      after: block ? newline + indent : "",
    };
  }
  const next = index === undefined ? undefined : children[index];
  const at = next?.start ?? closingOf(parent).getStart();
  const indent = indentOf(source, at);
  if (!startsLine(source, at)) {
    if (parent.children.length || !isBlock(source, outer))
      return { start: at, end: at, indent, before: "", after: "" };
    // Open up an empty element that has its line to itself.
    const inner = indent + style.step(indent);
    return {
      start: at,
      end: at,
      indent: inner,
      before: newline + inner,
      after: newline + indent,
    };
  }
  if (next)
    return {
      start: at,
      end: at,
      indent,
      before: "",
      after: newline + indent,
    };
  // Line up with the last child, or start one level deeper than the closing tag.
  const last = children.at(-1)?.start;
  const sibling =
    last !== undefined && startsLine(source, last)
      ? indentOf(source, last)
      : "";
  const inner =
    sibling.length > indent.length && sibling.startsWith(indent)
      ? sibling
      : indent + style.step(indent);
  return {
    start: at,
    end: at,
    indent: inner,
    before: inner.slice(indent.length),
    after: newline + indent,
  };
}

export const insertion = (
  { start, end, before, after }: Placement,
  text: string,
): Change => ({ start, end, text: before + text + after });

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
  // Of the spaces around it, one stays.
  const trailing =
    isBlank(before) || (/[ \t]$/.test(before) && !isBlank(after))
      ? /^[ \t]*/.exec(after)![0].length
      : 0;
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
  if (!startsLine(source, start)) return { start: end, end, text };
  // A comment at the end of the line stays with the element it is about.
  const [rest] = /^[^\r\n]*/.exec(source.slice(end))!;
  const commented = /^[ \t]*(\{\/\*(?:(?!\*\/).)*\*\/\}[ \t]*)*$/.test(rest);
  if (!commented) return { start: end, end, text };
  const at = rest.trim() ? end + rest.length : end;
  return {
    start: at,
    end: at,
    text: newlineOf(source) + indentOf(source, start) + text,
  };
}

/**
 * Move an element to a place outside itself, following the indentation there. `cut` is what
 * goes away at the old place.
 */
export function relocate(
  source: string,
  range: Range,
  target: Placement,
  verbatim: readonly Range[],
  cut: Change = removal(source, range),
): Edited {
  const inner = applyChanges(
    source,
    reindent(source, range, target.indent, verbatim),
  );
  const grown = inner.source.length - source.length;
  const text = inner.source.slice(range.start, range.end + grown);
  const edited = applyChanges(source, [cut, insertion(target, text)]);
  const start =
    target.start +
    target.before.length -
    (cut.start < target.start ? cut.end - cut.start : 0);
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
  style: Style,
): Change[] {
  const { start, end } = range;
  if (!isBlock(source, range))
    return [
      { start, end: start, text: open },
      { start: end, end, text: close },
    ];
  const newline = newlineOf(source);
  const indent = indentOf(source, start);
  const inner = indent + style.step(indent);
  return [
    { start, end: start, text: open + newline + inner },
    ...reindent(source, range, inner, verbatim),
    { start: end, end, text: newline + indent + close },
  ];
}
