import { htmlInfo } from "../../../../tooling/catalog";

/** What JSX calls the attributes that are spelled in another way in HTML. */
const jsxNames: Readonly<Record<string, string>> = {
  class: "className",
  for: "htmlFor",
  // The parser has them in small letters if the text was JSX already.
  ...Object.fromEntries(
    [
      ...["className", "htmlFor", "tabIndex", "colSpan", "rowSpan", "srcSet"],
      ...["readOnly", "maxLength", "autoComplete", "formAction"],
    ].map((name) => [name.toLowerCase(), name]),
  ),
};
/** What React sets once, so that the person can go on to change it. */
const initial: Readonly<Record<string, string>> = {
  value: "defaultValue",
  checked: "defaultChecked",
};
const flags = ["disabled", "hidden", "readonly", "required", "checked"];

/** The declarations of a `style`, of which none is split at a character inside brackets. */
function styleOf(css: string) {
  const parts = css.match(/(?:"[^"]*"|'[^']*'|\([^()]*\)|[^;"'()]|[()"'])+/g);
  const members = (parts ?? []).flatMap((part) => {
    const at = part.indexOf(":");
    const name = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    if (at < 0 || !name) return [];
    const key = name.startsWith("--")
      ? JSON.stringify(name)
      : name
          .replace(/^-ms-/, "ms-")
          .replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
    return `${key}: ${JSON.stringify(value)}`;
  });
  return `{{ ${members.join(", ")} }}`;
}

function attributeOf(tag: string, { name, value }: Attr) {
  if (name === "style") return `style=${styleOf(value)}`;
  const isInput = tag === "input" || tag === "textarea";
  const own = (isInput && initial[name]) || jsxNames[name] || name;
  if (flags.includes(name)) return own;
  const kind = htmlInfo(tag)?.props[own]?.kind;
  if (kind === "number" && /^\d+(?:\.\d+)?$/.test(value))
    return `${own}={${Number(value)}}`;
  return /["\\\n]/.test(value)
    ? `${own}={${JSON.stringify(value)}}`
    : `${own}="${value.replaceAll("&", "&amp;")}"`;
}

const textOf = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .replace(/[{}<>&]+/g, (c) => `{${JSON.stringify(c)}}`);
const isBlock = (node: Node) => {
  const info = htmlInfo(node.nodeName.toLowerCase());
  return !!info && !info.is.includes("phrasing");
};

function printed(nodes: Iterable<Node>, indent: string): string[] {
  const all = [...nodes].filter((n) => n.nodeType === 1 || n.nodeType === 3);
  const lines = !all.length || all.some(isBlock);
  const texts = all.flatMap((node) => {
    if (node.nodeType === 3) {
      const text = textOf(node.nodeValue ?? "");
      return lines ? (text.trim() ? text.trim() : []) : text;
    }
    const element = node as Element;
    // The parser keeps the names of SVG as they are.
    const tag = element.localName;
    const open = [
      tag,
      ...[...element.attributes].map((a) => attributeOf(tag, a)),
    ].join(" ");
    const inner = printed(element.childNodes, `${indent}  `);
    if (!inner.length) return `<${open} />`;
    return inner.length > 1 || [...element.childNodes].some(isBlock)
      ? `<${open}>\n${inner.map((l) => `${indent}  ${l}\n`).join("")}${indent}</${tag}>`
      : `<${open}>${inner[0]}</${tag}>`;
  });
  if (lines) return texts;
  const line = texts.join("").trim();
  return line ? [line] : [];
}

const htmlOnly = [
  // What JSX calls something else, or writes as an object.
  /<[^>]*\s(?:class|for|style|on[a-z]+|tabindex|colspan|rowspan|srcset|readonly|maxlength|autocomplete|formaction)=["']/,
  // No quotes.
  /<[a-z][^>]*\s[a-z-]+=[^"'{\s>]/,
  // Elements that never end.
  /<(?:br|hr|img|input|wbr|source|col)\b(?:[^>]*[^/>])?>/,
  /<!(?:--|doctype)/i,
];
/** Whether text is HTML that JSX would write in another way. */
export const isHtml = (text: string) =>
  /^\s*<[a-z!]/i.test(text) &&
  !/=\{/.test(text) &&
  htmlOnly.some((mark) => mark.test(text));

/**
 * HTML as a browser reads it, in JSX. Elements need no end there, and attributes have other names.
 * Nothing in it runs or loads, and nothing is left out but comments, so that whatever cannot be
 * pasted is still named.
 */
export function jsxOfHtml(html: string) {
  const template = `<template>${html}</template>`;
  const { content } = new DOMParser()
    .parseFromString(template, "text/html")
    .querySelector("template")!;
  return printed(content.childNodes, "").join("\n");
}
