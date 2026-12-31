import { entities } from "./entities";
import { indentOf, isBlock, newlineOf, type Range } from "./layout";
import { printExpression } from "./print";
import type { Style } from "./style";

/** One character of the text and where the source has it. */
type Atom = Range & { char: string };

const reference = /^&(?:#(\d+)|#x([\da-fA-F]+)|([A-Za-z\d_]+));/;
/** The character reference at the start of the text. */
function decode(text: string): { char: string; length: number } | undefined {
  const match = reference.exec(text);
  if (!match) return;
  const [{ length }, decimal, hex, name] = match;
  const code = decimal
    ? Number.parseInt(decimal, 10)
    : hex
      ? Number.parseInt(hex, 16)
      : entities.get(name);
  // Zero and surrogates are not characters of their own.
  if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return;
  return { char: String.fromCodePoint(code), length };
}

function read(source: string, start: number, end: number) {
  const atoms: Atom[] = [];
  for (let at = start; at < end; ) {
    const found = source[at] === "&" && decode(source.slice(at, end));
    const char = found
      ? found.char
      : String.fromCodePoint(source.codePointAt(at)!);
    const next = at + (found ? found.length : char.length);
    atoms.push({ char, start: at, end: next });
    at = next;
  }
  return atoms;
}

/** What JSX makes of literal text: lines are trimmed, and joined with one space. */
function readText(raw: string): Atom[] {
  const atoms: Atom[] = [];
  const lines = raw.split("\n");
  let start = 0;
  lines.forEach((line, i) => {
    const before = i ? /^[ \t\r]*/.exec(line)![0].length : 0;
    const after = i < lines.length - 1 ? /[ \t\r]*$/.exec(line)![0].length : 0;
    if (before + after < line.length) {
      const last = atoms.at(-1);
      const from = start + before;
      if (last) atoms.push({ char: " ", start: last.end, end: from });
      atoms.push(...read(raw, from, start + line.length - after));
    }
    start += line.length + 1;
  });
  return atoms;
}
const join = (atoms: readonly Atom[]) => atoms.map((a) => a.char).join("");

/** The text a person reads, or nothing when it has line breaks that tools disagree on. */
export const textOf = (raw: string) =>
  /\r(?!\n)|[\u2028\u2029]/.test(raw) ? undefined : join(readText(raw));
/** The value of a quoted attribute. */
export const attributeOf = (raw: string) => join(read(raw, 0, raw.length));

// eslint-disable-next-line no-control-regex
const control = /[\u0000-\u001f\u007f\u2028\u2029]/;

/**
 * Writes only the characters that differ, so that untouched character
 * references and line breaks stay as they are. `escapes` has the characters
 * that cannot stand for themselves.
 */
function splice(
  raw: string,
  old: readonly Atom[],
  value: string,
  escapes: Readonly<Record<string, string>>,
) {
  const next = [...value];
  let head = 0;
  while (
    head < Math.min(old.length, next.length) &&
    old[head].char === next[head]
  )
    head++;
  let tail = 0;
  while (
    tail < Math.min(old.length, next.length) - head &&
    old[old.length - 1 - tail].char === next[next.length - 1 - tail]
  )
    tail++;
  const start = head ? old[head - 1].end : (old[0]?.start ?? 0);
  const end = tail
    ? old[old.length - tail].start
    : (old.at(-1)?.end ?? raw.length);
  const middle = next.slice(head, next.length - tail);
  if (middle.some((char) => control.test(char))) return;
  let text = raw.slice(end);
  for (const char of middle.reverse()) {
    const plain = char !== "&" || !decode("&" + text);
    text = (plain ? (escapes[char] ?? char) : "&amp;") + text;
  }
  return { text: raw.slice(0, start) + text, at: start };
}

const textEscapes = {
  "<": "&lt;",
  ">": "&gt;",
  "{": "&#123;",
  "}": "&#125;",
  "\u00a0": "&nbsp;",
};

/**
 * The new text between quotes, or nothing when it needs an expression. New
 * quotes in it stand for themselves.
 */
export function rewriteAttribute(raw: string, value: string) {
  const next = splice(raw, read(raw, 0, raw.length), value, {});
  return next && attributeOf(next.text) === value ? next.text : undefined;
}

/** As many words as fit, but at least one. */
function fill({ columns }: Style, text: string, room: number, after: number) {
  if (columns(text) + after <= room) return [text, ""];
  let best = -1;
  for (let at = text.indexOf(" "); at >= 0; at = text.indexOf(" ", at + 1)) {
    // A line break stands for exactly one space.
    if (!at || at === text.length - 1) continue;
    if (/[ \t]/.test(text[at - 1]) || /[ \t]/.test(text[at + 1])) continue;
    if (best >= 0 && columns(text.slice(0, at)) > room) break;
    best = at;
  }
  return best < 0 ? [text, ""] : [text.slice(0, best), text.slice(best + 1)];
}

/**
 * Breaks the changed line where it became too long. What does not fit moves to
 * the start of the next line, until a line has room for it.
 */
function wrap(
  source: string,
  range: Range,
  old: string,
  text: string,
  at: number,
  style: Style,
) {
  const { columns, width: limit } = style;
  const newline = newlineOf(source);
  const line = source.lastIndexOf("\n", range.start - 1) + 1;
  const before = source.slice(line, range.start);
  const after = /^[^\r\n]*/.exec(source.slice(range.end))![0];
  const lines = text.split("\n");
  const index = text.slice(0, at).split("\n").length - 1;
  const bare = (line: string) => line.replace(/[ \t\r]+$/, "");
  const extent = (all: readonly string[]) =>
    columns(
      (index ? "" : before) +
        (index < all.length - 1 ? bare(all[index]) : all[index] + after),
    );
  const was = old.split("\n");
  const width = extent(lines);
  if (width <= limit || (index < was.length && width <= extent(was)))
    return text;
  // Somebody breaks these lines by hand, or at another width. The words around the change stay.
  const isOver = (line: string, i: number) => {
    const isLast = i === was.length - 1;
    const words = (isLast ? line : bare(line)).replace(/^[ \t]+/, "");
    const taken = columns(
      (i ? "" : before) + line.slice(0, /^[ \t]*/.exec(line)![0].length),
    );
    return !!fill(style, words, limit - taken, isLast ? columns(after) : 0)[1];
  };
  if (was.some(isOver)) return text;
  const margin = /^[ \t]*/.exec(lines[index || 1] ?? "")![0];
  const own = indentOf(source, range.start);
  const indent = index || margin ? margin : own + style.step(own);
  /** The words of a line. The last one ends where the closing tag starts. */
  const words = (i: number) =>
    i < lines.length - 1 ? bare(lines[i]) : lines[i];
  const wrapped: string[] = [];
  let rest = index ? words(index).slice(margin.length) : words(0);
  let next = index + 1;
  while (rest) {
    const inside = wrapped.length || index;
    const last = next === lines.length;
    const [head, tail] = fill(
      style,
      rest,
      limit - columns(inside ? indent : before),
      last ? columns(after) : 0,
    );
    wrapped.push((inside ? indent : "") + head);
    rest = tail;
    if (!rest || last || !lines[next].trim()) continue;
    rest += " " + words(next++).replace(/^[ \t]+/, "");
  }
  return (
    lines
      .slice(0, index)
      .map((line) => line + "\n")
      .join("") +
    wrapped.join(newline) +
    (next < lines.length ? newline + lines.slice(next).join("\n") : "")
  );
}

/** Gives long text in an element that has its lines to itself lines of its own. */
function open(source: string, element: Range, text: string, style: Style) {
  const newline = newlineOf(source);
  const indent = indentOf(source, element.start);
  const inner = indent + style.step(indent);
  const lines: string[] = [];
  for (let rest = text; rest; ) {
    const [head, tail] = fill(
      style,
      rest,
      style.width - style.columns(inner),
      0,
    );
    lines.push(newline + inner + head);
    rest = tail;
  }
  return lines.join("") + newline + indent;
}

/**
 * The new source of literal text at `range`. `element` is given when the text
 * is all there is between its tags.
 */
export function rewriteText(
  source: string,
  range: Range,
  value: string,
  style: Style,
  element?: Range,
): string {
  const { columns, width } = style;
  const raw = source.slice(range.start, range.end);
  const old = readText(raw);
  const quoted = () => {
    const first = old[0]?.start ?? 0;
    const last = old.at(-1)?.end ?? raw.length;
    return raw.slice(0, first) + printExpression(value) + raw.slice(last);
  };
  let text = value;
  let [lead, trail] = ["", ""];
  if (element) {
    if (!value.trim()) return quoted();
    // Formatters drop or move spaces next to a tag.
    if (
      (/^[^\S\u00a0]/.test(value) && old[0]?.char !== value[0]) ||
      (/[^\S\u00a0]$/.test(value) && old.at(-1)?.char !== value.at(-1))
    )
      return quoted();
  } else {
    // A space next to a line break only survives as an expression.
    const first = old[0]?.start ?? 0;
    const last = old.at(-1)?.end ?? raw.length;
    if (text.startsWith(" ") && raw.slice(0, first).includes("\n")) {
      lead = '{" "}';
      text = text.slice(1);
    }
    if (text.endsWith(" ") && raw.slice(last).includes("\n")) {
      trail = '{" "}';
      text = text.slice(0, -1);
    }
  }
  const next = splice(raw, old, text, textEscapes);
  if (!next) return quoted();
  let result = next.text;
  const line = source.lastIndexOf("\n", range.start - 1) + 1;
  const single = !raw.includes("\n");
  if (!single) result = wrap(source, range, raw, result, next.at, style);
  else if (
    element &&
    result.trim() === result &&
    isBlock(source, element) &&
    result.includes(" ")
  ) {
    const rest = /^[^\r\n]*/.exec(source.slice(range.end))![0];
    const before = columns(source.slice(line, range.start)) + columns(rest);
    const length = before + columns(result);
    const had = before + columns(raw);
    // One that was too long before is as somebody wants it.
    const wasOver = had > width && raw.includes(" ");
    if (length > width && length > had && !wasOver)
      result = open(source, element, result, style);
  }
  if (textOf(result) !== text) return quoted();
  if (!lead && !trail) return result;
  const atoms = readText(result);
  const first = atoms[0]?.start ?? 0;
  const last = atoms.at(-1)?.end ?? result.length;
  return (
    result.slice(0, first) +
    lead +
    result.slice(first, last) +
    trail +
    result.slice(last)
  );
}

/** Source on one line, cut to a length that fits into a model. */
export function excerpt(source: string, limit = 200) {
  const text = source
    .split("\n")
    .map((line) => line.replace(/^[ \t\r]+|[ \t\r]+$/g, ""))
    .filter(Boolean)
    .join(" ");
  const all = [...text];
  return all.length > limit
    ? all
        .slice(0, limit - 1)
        .join("")
        .replace(/ +$/, "") + "…"
    : text;
}
