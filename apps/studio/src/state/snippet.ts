import { components, htmlInfo, type Layer } from "../../../../tooling/catalog";
import { closing } from "./lint";
import { isLiteral } from "./literal";
import { indexOf, subtreeEnd } from "./tree";

/** The source of a layer as it would look at the start of a line, with catalog names. */
export function tsxOf(source: string, layers: readonly Layer[], id: string) {
  const index = indexOf(layers, id);
  const layer = layers[index];
  if (!layer) return "";
  let text = source.slice(layer.start, layer.end);
  const rename = (at: number, name: string) => {
    const from = at - layer.start;
    const tag = /^[\w$.]+/.exec(text.slice(from))?.[0] ?? "";
    text = text.slice(0, from) + name + text.slice(from + tag.length);
  };
  // From the end, so that earlier positions stay right. A file can import with another name.
  const tags = layers
    .slice(index, subtreeEnd(layers, index))
    .flatMap(({ start, end, opening, name }) => {
      const close = source.lastIndexOf("</", end - 1);
      const own = !opening.endsWith("/>") && close >= start + opening.length;
      return [
        { at: start + 1, name },
        ...(own ? [{ at: close + 2, name }] : []),
      ];
    });
  for (const { at, name } of tags.sort((a, b) => b.at - a.at)) rename(at, name);
  const [first, ...rest] = text.split("\n");
  const indent = Math.min(
    ...rest.filter((l) => l.trim()).map((l) => l.search(/\S/)),
  );
  return [first, ...rest.map((l) => l.slice(indent))].join("\n");
}

const words = new Set(
  "const else false if let new null return true typeof undefined void".split(
    " ",
  ),
);
/** What Studio gives a new component until the app does something there. */
const isStub = (code: string) => code.trim() === "() => {}";
/**
 * Whether a function names nothing but its parameters and what it declares, so that it does the
 * same in any file. What is not certain does not count.
 */
export function isSelfContained(code: string) {
  if (isStub(code)) return true;
  const bare = code
    .trim()
    .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""')
    .replaceAll("...", " ");
  const [, list, one] =
    /^(?:\(([\w$\s,]*)\)|([A-Za-z_$][\w$]*))\s*=>/.exec(bare) ?? [];
  if (list === undefined && !one) return false;
  // A template, an expression, a comment or an element can hide a name.
  if (/[`/<@#\\]/.test(bare) || /[^\x20-\x7e\s]/.test(bare)) return false;
  const own = new Set((one ?? list).split(",").map((name) => name.trim()));
  for (const [, name] of bare.matchAll(/\b(?:const|let)\s+([\w$]+)/g))
    own.add(name);
  // Neither a member nor the key of an object.
  const names = bare.matchAll(
    /(?<![\w$.])([A-Za-z_$][\w$]*)|(?<=\?\.)([A-Za-z_$][\w$]*)/g,
  );
  for (const { 1: name, index } of names) {
    if (!name || words.has(name) || own.has(name)) continue;
    const isKey =
      /[{,]\s*$/.test(bare.slice(0, index)) &&
      /^\s*:/.test(bare.slice(index + name.length));
    if (!isKey) return false;
  }
  return true;
}
/** Whether it is nothing but values, as an edit server takes them from any clipboard. */
export const isPlain = (tsx: string) => !hasCode(tsx, true);

/**
 * Whether some of it is decided by code, which a copy in another place cannot have. A handler that
 * needs nothing around it can.
 */
export function hasCode(tsx: string, strict = false): boolean {
  for (let i = 0; i < tsx.length; i++) {
    if (tsx[i] === '"') {
      // The value of an attribute, unless it is a quotation mark in the text.
      const end = tsx[i - 1] === "=" ? tsx.indexOf('"', i + 1) : -1;
      if (end > 0) i = end;
    } else if (tsx[i] === "{") {
      const end = closing(tsx, i);
      const code = tsx.slice(i + 1, end - 1);
      const travels =
        !strict &&
        tsx[i - 1] === "=" &&
        (code.trim().startsWith("<") ? !hasCode(code) : isSelfContained(code));
      if (!isLiteral(code) && !travels) return true;
      i = end - 1;
    }
  }
  return false;
}

/**
 * The outermost elements of a snippet, or undefined for text that is not made of components of Nox,
 * and with `html` of the tags that can be inserted either.
 */
export function rootsOf(tsx: string, html = false): string[] | undefined {
  const roots: string[] = [];
  const controls = ["input", "textarea"];
  // One with a label beside it is worth something by itself.
  const labelled = html && /<label\b[^>]*\shtmlFor=/.test(tsx);
  let depth = 0;
  for (let i = 0; i < tsx.length; ) {
    if (tsx[i] === "{") {
      i = closing(tsx, i);
      continue;
    }
    if (tsx[i] !== "<") {
      if (!depth && tsx[i].trim()) return;
      i++;
      continue;
    }
    const tag = /^<(\/?)([A-Za-z][\w$]*)/.exec(tsx.slice(i));
    if (!tag) return;
    // The edit server looks closer at what a native control is in and has.
    if (
      !Object.hasOwn(components, tag[2]) &&
      !(html && htmlInfo(tag[2])) &&
      !((depth || labelled) && controls.includes(tag[2]))
    )
      return;
    if (!tag[1] && !depth) roots.push(tag[2]);
    i += tag[0].length;
    while (i < tsx.length && tsx[i] !== ">") {
      if (tsx[i] === "{") i = closing(tsx, i);
      else if (tsx[i] === '"' || tsx[i] === "'")
        i = tsx.indexOf(tsx[i], i + 1) + 1 || tsx.length;
      else i++;
    }
    if (tag[1]) depth--;
    else if (tsx[i - 1] !== "/") depth++;
    i++;
  }
  return roots.length && !depth ? roots : undefined;
}

/** Plain text as the element a designer expects from pasting it. */
export function textSnippet(text: string, tag = "Text") {
  const line = text.trim().replace(/\s+/g, " ").slice(0, 512);
  // A string expression needs no JSX escapes.
  const content = /[{}<>&]/.test(line) ? `{${JSON.stringify(line)}}` : line;
  return line && `<${tag}>${content}</${tag}>`;
}
