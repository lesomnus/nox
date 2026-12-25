import {
  infoOf,
  lintScreen,
  type Layer,
  type NodeCommand,
  type ScreenNode,
} from "../../../../tooling/catalog";
import { catalogName, isForeign } from "./nesting";
import { childrenOf } from "./tree";

export type Issue = {
  layer?: string;
  line: number;
  message: string;
  /** An edit that solves it. */
  fix?: NodeCommand;
};

type Attribute = { name: string; start: number; end: number; text?: string };
/** Split an opening tag into attributes without looking inside their values. */
export function attributesOf(opening: string): Attribute[] {
  const found: Attribute[] = [];
  let i = /^<\s*[\w.$]+/.exec(opening)?.[0].length ?? 0;
  while (i < opening.length) {
    const name = /^[A-Za-z_$][\w$:-]*/.exec(opening.slice(i))?.[0];
    if (!name) {
      i = opening[i] === "{" ? closing(opening, i) : i + 1;
      continue;
    }
    const start = i;
    i += name.length;
    const equals = /^\s*=\s*/.exec(opening.slice(i))?.[0];
    if (!equals) {
      found.push({ name, start, end: i });
      continue;
    }
    i += equals.length;
    const from = i;
    i =
      opening[i] === "{"
        ? closing(opening, i)
        : opening.indexOf(opening[i], i + 1) + 1 || opening.length;
    found.push({ name, start, end: i, text: opening.slice(from, i) });
  }
  return found;
}
/** The end of a brace group, skipping braces in strings. */
export function closing(text: string, start: number) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === "{") depth++;
    else if (c === "}" && !--depth) return i + 1;
    else if (c === '"' || c === "'" || c === "`") {
      for (i++; i < text.length && text[i] !== c; i++)
        if (text[i] === "\\") i++;
    }
  }
  return text.length;
}

/** The screen as the catalog rules see it, keeping the layer of every node. */
function screenTree(source: string, layers: readonly Layer[]) {
  const owner = new Map<ScreenNode, Layer>();
  function build(layer: Layer): ScreenNode {
    const props: Record<string, unknown> = {};
    const attributes = attributesOf(layer.opening);
    for (const { name, text } of attributes) {
      const field = layer.fields.find((f) => f.name === name);
      props[name] = field?.value ?? text ?? true;
    }
    const inner = layer.start + layer.opening.length;
    const all = childrenOf(layers, layer.id).flatMap((l) =>
      l.fragment ? childrenOf(layers, l.id) : [l],
    );
    const children = all.filter((l) => l.start >= inner).map(build);
    const slots: Record<string, ScreenNode[]> = {};
    for (const child of all.filter((l) => l.start < inner)) {
      const at = child.start - layer.start;
      const slot = attributes.find((a) => a.start <= at && at < a.end);
      if (slot) (slots[slot.name] ??= []).push(build(child));
    }
    // Text, expressions and other elements between the child layers.
    let rest = "";
    let from = inner;
    for (const child of all.filter((l) => l.start >= inner)) {
      rest += source.slice(from, child.start);
      from = Math.max(from, child.end);
    }
    rest += source.slice(from, layer.end).replace(/<\/[^<]*$/, "");
    rest = rest.replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "").trim();
    if (rest) {
      const accepts = infoOf(catalogName(layer))?.slots.children?.accepts;
      if (accepts === "any" || accepts?.includes("text") || !/[{<]/.test(rest))
        children.push({ name: "text" });
      // An expression cannot be checked, but it does count as content.
      else props.children = rest;
    }
    const name = catalogName(layer);
    const node: ScreenNode = { name, props, children, slots };
    owner.set(node, layer);
    return node;
  }
  const roots = layers.filter((l) => l.depth === 0).map(build);
  return { roots, owner };
}

function find(root: ScreenNode, path: readonly (string | number)[]) {
  let node: ScreenNode | undefined = root;
  let slot: string | undefined;
  for (const step of path) {
    if (typeof step === "string") {
      slot = step;
      continue;
    }
    node = slot ? node?.slots?.[slot]?.[step] : node?.children?.[step];
    slot = undefined;
  }
  return node;
}

/** Imports of Nox components that nothing in the file mentions. */
function unusedImports(source: string): Issue[] {
  const imports = /import\s*\{([^}]*)\}\s*from\s*["']@lesomnus\/nox["']/g;
  return [...source.matchAll(imports)].flatMap((match) => {
    const elsewhere =
      source.slice(0, match.index) +
      source.slice(match.index + match[0].length);
    const names = match[1]
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "")
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part && !part.startsWith("type "))
      .map((part) => part.split(/\s+as\s+/).at(-1)!);
    return names
      .filter(
        (name) => !new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(elsewhere),
      )
      .map((name) => ({
        line: source
          .slice(0, match.index + match[0].search(new RegExp(`\\b${name}\\b`)))
          .split("\n").length,
        message: `${name} is imported but not used.`,
      }));
  });
}

/** Everything worth fixing before the screen goes to the application. */
export function lintSource(source: string, layers: readonly Layer[]): Issue[] {
  // The text and the layers arrive separately and can differ briefly.
  if (layers.some((l) => !source.startsWith(l.opening, l.start))) return [];
  const { roots, owner } = screenTree(source, layers);
  const problems = roots.flatMap((root) =>
    lintScreen(root).flatMap(({ path, message }): Issue[] => {
      const node = find(root, path);
      const layer = node && owner.get(node);
      // Nobody knows where a component of the app may be.
      return layer && !isForeign(layer)
        ? [{ layer: layer.id, line: layer.line, message }]
        : [];
    }),
  );
  return [...problems, ...unusedImports(source)];
}
