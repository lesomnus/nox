import { components, type Layer } from "../../../../tooling/catalog";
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

/** Whether some of it is decided by code, which a copy in another place cannot have. */
export function hasCode(tsx: string) {
  for (let i = 0; i < tsx.length; i++) {
    if (tsx[i] === '"') {
      // The value of an attribute, unless it is a quotation mark in the text.
      const end = tsx[i - 1] === "=" ? tsx.indexOf('"', i + 1) : -1;
      if (end > 0) i = end;
    } else if (tsx[i] === "{") {
      const end = closing(tsx, i);
      if (!isLiteral(tsx.slice(i + 1, end - 1))) return true;
      i = end - 1;
    }
  }
  return false;
}

/** The outermost components of a snippet, or undefined for text that is not made of Nox components. */
export function rootsOf(tsx: string): string[] | undefined {
  const roots: string[] = [];
  const controls = ["input", "textarea"];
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
      !(depth && controls.includes(tag[2]))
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
export function textSnippet(text: string) {
  const line = text.trim().replace(/\s+/g, " ").slice(0, 512);
  // A string expression needs no JSX escapes.
  const content = /[{}<>&]/.test(line) ? `{${JSON.stringify(line)}}` : line;
  return line && `<Text>${content}</Text>`;
}
