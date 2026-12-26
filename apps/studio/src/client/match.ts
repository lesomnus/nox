import type { Layer } from "../../../../tooling/catalog";

type Layers = readonly Layer[];
/** What became of a layer when somebody else changed the file. */
export type Match = {
  to: string;
  /** Its own properties and text are what they were. */
  same: boolean;
  /** Everything inside it is, too. */
  whole: boolean;
  /** It has the same children in the same places, although they may have changed. */
  placed: boolean;
};
export type Matches = ReadonlyMap<string, Match>;
type Tree = { layer: Layer; own: string; all: string; children: Tree[] };

function plant(layers: Layers): Tree[] {
  const roots: Tree[] = [];
  const path: Tree[] = [];
  for (const layer of layers) {
    const content = layer.fields.find((f) => f.name === "content");
    const text = content?.locked ?? content?.value ?? "";
    const own = `${layer.name}\0${layer.opening}\0${text}`;
    const tree: Tree = { layer, own, all: own, children: [] };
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
    const pair = ([a, b]: [Tree, Tree], certain: boolean) => {
      const placed =
        a.children.length === b.children.length &&
        a.children.every((c, i) => c.layer.name === b.children[i].layer.name);
      found.set(a.layer.id, {
        to: b.layer.id,
        same: certain && a.own === b.own,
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
    for (const p of common(gone, come, "name"))
      pair(p, sure && left.get(name(p[0])) === right.get(name(p[0])));
  };
  compare(plant(before), plant(after), true);
  return found;
}
