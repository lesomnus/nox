import type { Layer } from "../../../../tooling/catalog";

type Layers = readonly Layer[];
/** What became of a layer when somebody else changed the file. */
export type Match = {
  to: string;
  /** Its own properties and text are what they were. */
  same: boolean;
  /**
   * The names of its attributes that are not what they were, with `content` for its text.
   * Undefined if nobody can tell, also because it may be another layer in the same place.
   */
  changed?: ReadonlySet<string>;
  /** Everything inside it is, too. */
  whole: boolean;
  /** It has the same children in the same places, although they may have changed. */
  placed: boolean;
};
export type Matches = ReadonlyMap<string, Match>;
type Tree = {
  layer: Layer;
  text: string;
  own: string;
  all: string;
  children: Tree[];
};

function plant(layers: Layers): Tree[] {
  const roots: Tree[] = [];
  const path: Tree[] = [];
  for (const layer of layers) {
    const content = layer.fields.find((f) => f.name === "content");
    const text = String(content?.locked ?? content?.value ?? "");
    const own = `${layer.name}\0${layer.opening}\0${text}`;
    const tree: Tree = { layer, text, own, all: own, children: [] };
    path.length = Math.min(path.length, layer.depth);
    (path.at(-1)?.children ?? roots).push(tree);
    path.push(tree);
  }
  const close = (tree: Tree) => {
    tree.children.forEach(close);
    tree.all = `(${tree.own}${tree.children.map((c) => c.all).join("")})`;
  };
  roots.forEach(close);
  return roots;
}

/** Pairs of equal items in the same order, as many as possible. */
function common(before: Tree[], after: Tree[], key: "all" | "name") {
  const of = (t: Tree) => (key === "all" ? t.all : t.layer.name);
  const pairs: [Tree, Tree][] = [];
  let head = 0;
  let [m, n] = [before.length, after.length];
  while (head < m && head < n && of(before[head]) === of(after[head]))
    pairs.push([before[head], after[head++]]);
  while (m > head && n > head && of(before[m - 1]) === of(after[n - 1]))
    pairs.push([before[--m], after[--n]]);
  const a = before.slice(head, m);
  const b = after.slice(head, n);
  const best = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      best[i][j] =
        of(a[i]) === of(b[j])
          ? best[i + 1][j + 1] + 1
          : Math.max(best[i + 1][j], best[i][j + 1]);
  for (let i = 0, j = 0; i < a.length && j < b.length; )
    if (of(a[i]) === of(b[j])) pairs.push([a[i++], b[j++]]);
    else if (best[i + 1][j] >= best[i][j + 1]) i++;
    else j++;
  return pairs;
}
/** Where an expression ends that begins with this brace, or -1 if that is hard to tell. */
function endOfBraces(text: string, start: number) {
  let depth = 0;
  for (let at = start; at < text.length; at++) {
    const c = text[at];
    if (c === "{") depth++;
    else if (c === "}") {
      if (!--depth) return at + 1;
    } else if (c === '"' || c === "'") {
      const [quoted] =
        /^(["'])(?:\\.|(?!\1)[^\\\n])*\1/.exec(text.slice(at)) ?? [];
      if (!quoted) return -1;
      at += quoted.length - 1;
    } else if (c === "`" || c === "/" || c === "<")
      // Templates, comments, regular expressions, elements and types can have anything in them.
      return -1;
  }
  return -1;
}
/**
 * The attributes of an opening tag as they are written, by their names. What is spread into it has
 * the name `...`. Undefined for a tag that is hard to read without a parser.
 */
function attributesOf(opening: string): Map<string, string> | undefined {
  const [tag] = /^<[\w.:$-]+/.exec(opening) ?? [];
  if (!tag) return;
  const found = new Map<string, string>();
  const add = (name: string, text: string) =>
    found.set(name, (found.get(name) ?? "") + text);
  let at = tag.length;
  for (;;) {
    at += /^\s*/.exec(opening.slice(at))![0].length;
    const rest = opening.slice(at);
    if (/^\/?\s*>$/.test(rest)) return found;
    if (rest.startsWith("{")) {
      const end = endOfBraces(opening, at);
      if (end < 0) return;
      add("...", opening.slice(at, end));
      at = end;
      continue;
    }
    const [head, name, equals] = /^([\w:$-]+)(\s*=\s*)?/.exec(rest) ?? [];
    if (!head || !name) return;
    at += head.length;
    let value = "";
    if (equals && opening[at] === "{") {
      const end = endOfBraces(opening, at);
      if (end < 0) return;
      value = opening.slice(at, end);
    } else if (equals) {
      value = /^(?:"[^"]*"|'[^']*')/.exec(opening.slice(at))?.[0] ?? "";
      if (!value) return;
    }
    add(name, `${value};`);
    at += value.length;
  }
}
/** See `Match.changed`, for two layers of which nothing but the place and the name is known. */
function difference(a: Tree, b: Tree): Set<string> | undefined {
  const [old, now] = [a, b].map((t) => attributesOf(t.layer.opening));
  // What is spread can set everything.
  if (!old || !now || old.get("...") !== now.get("...")) return;
  const changed = new Set(
    [...old.keys(), ...now.keys()].filter((n) => old.get(n) !== now.get(n)),
  );
  // One that has nothing left of what it was took the place of the other.
  const inside = new Set(a.children.map((c) => c.all));
  const alike =
    [...old.keys()].some((n) => !changed.has(n)) ||
    !changed.size ||
    (!!a.text && a.text === b.text) ||
    b.children.some((c) => inside.has(c.all));
  if (a.text !== b.text) changed.add("content");
  return alike ? changed : undefined;
}
/** The layers in the same gap between those that stayed equal, by their names. */
function gapsOf(trees: Tree[], known: ReadonlySet<Tree>) {
  const gaps = new Map<Tree, string>();
  let gap = 0;
  for (const t of trees)
    if (known.has(t)) gap++;
    else gaps.set(t, `${gap} ${t.layer.name}`);
  return gaps;
}
function countOf(trees: Tree[], key: (t: Tree) => string) {
  const counts = new Map<string, number>();
  for (const t of trees) counts.set(key(t), (counts.get(key(t)) ?? 0) + 1);
  return counts;
}

/**
 * Finds the layers of one version in another that was written elsewhere, so nobody knows how they
 * moved. Layers that cannot be told apart, such as one of two equal siblings that is gone, are
 * matched for the selection but never `same`, because an edit could reach the wrong one.
 */
export function matchLayers(before: Layers, after: Layers): Matches {
  const found = new Map<string, Match>();
  const compare = (old: Tree[], now: Tree[], sure: boolean) => {
    const pair = ([a, b]: [Tree, Tree], certain: boolean, alone = false) => {
      const placed =
        a.children.length === b.children.length &&
        a.children.every((c, i) => c.layer.name === b.children[i].layer.name);
      found.set(a.layer.id, {
        to: b.layer.id,
        same: certain && a.own === b.own,
        ...(certain &&
          (a.own === b.own || alone) && {
            changed: a.own === b.own ? new Set() : difference(a, b),
          }),
        whole: certain && a.all === b.all,
        placed: certain && placed,
      });
      compare(a.children, b.children, certain);
    };
    const equal = common(old, now, "all");
    const all = (t: Tree) => t.all;
    const [had, has] = [countOf(old, all), countOf(now, all)];
    for (const p of equal)
      pair(p, sure && had.get(p[0].all) === has.get(p[0].all));
    const known = new Set(equal.flat());
    const rest = (trees: Tree[]) => trees.filter((t) => !known.has(t));
    const [gone, come] = [rest(old), rest(now)];
    const name = (t: Tree) => t.layer.name;
    const [left, right] = [countOf(gone, name), countOf(come, name)];
    // It is the same layer if it is the only one of its kind between two others, or if it has kept
    // something that no other one there has.
    const [from, to] = [gapsOf(old, known), gapsOf(now, known)];
    const only = (a: Tree, b: Tree, key: (t: Tree) => string) => {
      const same = (gaps: Map<Tree, string>, t: Tree) =>
        [...gaps].filter(
          ([o, gap]) => gap === gaps.get(t) && key(o) === key(t),
        );
      return (
        from.get(a) === to.get(b) &&
        key(a) === key(b) &&
        same(from, a).length === 1 &&
        same(to, b).length === 1
      );
    };
    const keys = [name, (t: Tree) => t.layer.opening, (t: Tree) => t.text];
    for (const p of common(gone, come, "name"))
      pair(
        p,
        sure && left.get(name(p[0])) === right.get(name(p[0])),
        keys.some((key) => only(...p, key)),
      );
  };
  compare(plant(before), plant(after), true);
  return found;
}
