import type { Layer } from "../../../../tooling/catalog";
import { subtreeEnd } from "./tree";

/** One layer that a draft is different in. */
export type LayerChange = {
  /** A wrapped one is new and around layers that were there before. */
  kind: "added" | "wrapped" | "changed" | "moved" | "removed";
  /** The layer now, or the one around the place where it was. */
  node: string;
  before?: Layer;
  after?: Layer;
  /** Where a removed one was among the children of `node`. */
  index?: number;
  /** Where a moved one was: the container as it is called now, and the place in it. */
  home?: { node: string; index: number };
  /** Of an added or removed one: it has layers inside that are older, or that are still there. */
  open?: true;
  /** Of a changed one: it is about all of the element and not only about its tag. */
  whole?: true;
};

type Tree = {
  layer: Layer;
  parent?: Tree;
  children: Tree[];
  /** Its tag and its words, without the layers inside. */
  own: string;
  words: string;
  /** What it shows by code, if no layers are inside. */
  code: string;
  /** Equal for trees that are the same. */
  all: number;
  size: number;
  /** The same layer in the other version. */
  twin?: Tree;
};

// The breaks of a line are no change, except in a string.
const flat = (code: string) =>
  code.replace(
    /("[^"]*"|'[^']*'|`[^`]*`)|\s+|,(?=\s*[\]})])/g,
    (_, text?: string) => text ?? "",
  );

/** Whether it is between the tags of its parent, and not in a property. */
const isWithin = ({ layer, parent }: Tree) =>
  layer.start >= parent!.layer.openingEnd;
/** The words of an element, and the code for what it shows apart from other layers. */
function contentOf({ fields }: Layer, full: boolean) {
  const all = fields.filter((f) => /^content(\.|$)/.test(f.name));
  const words = all.flatMap((f) => f.value ?? []).join("<>");
  const code = full ? "" : all.map((f) => f.locked ?? "").join("");
  return { words: words.trim(), code };
}

/** The layers as trees, the outermost first, and all of them in the order of the file. */
function plant(layers: readonly Layer[], numbers: Map<string, number>) {
  const every: Tree[] = [];
  const grow = (from: number, to: number, parent?: Tree) => {
    const trees: Tree[] = [];
    for (let i = from; i < to; ) {
      const end = subtreeEnd(layers, i);
      const layer = layers[i];
      const tree: Tree = {
        layer,
        parent,
        children: [],
        own: "",
        words: "",
        code: "",
        all: 0,
        size: end - i,
      };
      every.push(tree);
      tree.children = grow(i + 1, end, tree);
      Object.assign(tree, contentOf(layer, tree.children.some(isWithin)));
      // A layer in a property has a change of its own.
      let opening = "";
      let at = layer.start;
      for (const { layer: inner } of tree.children)
        if (inner.start >= at && inner.end <= layer.openingEnd) {
          opening += `${layer.opening.slice(at - layer.start, inner.start - layer.start)}<>`;
          at = inner.end;
        }
      opening += layer.opening.slice(at - layer.start);
      tree.own = `${flat(opening)}\0${tree.words}`;
      const all = `${tree.own}\0${tree.code}\0${tree.children.map((c) => c.all).join()}`;
      tree.all = numbers.get(all) ?? numbers.size + 1;
      numbers.set(all, tree.all);
      trees.push(tree);
      i = end;
    }
    return trees;
  };
  return { roots: grow(0, layers.length), every };
}

function pair(a: Tree, b: Tree) {
  a.twin = b;
  b.twin = a;
}
/** Two that are the same, with everything inside if that is the same too. */
function pairAll(a: Tree, b: Tree) {
  if (!a.twin && !b.twin) pair(a, b);
  if (a.all !== b.all) return;
  a.children.forEach((child, i) => pairAll(child, b.children[i]));
}

/** The words in a tree, or its tags if it has none. */
function* told(tree: Tree, words: boolean): Generator<string> {
  yield words ? tree.words || tree.code : tree.own;
  for (const child of tree.children) yield* told(child, words);
}
/** How much two have in common, from 0 to 1. */
function likeness(a: Tree, b: Tree, words: boolean) {
  const count = new Map<string, number>();
  let [all, both] = [0, 0];
  for (const text of told(a, words)) {
    if (!text) continue;
    all++;
    count.set(text, (count.get(text) ?? 0) + 1);
  }
  for (const text of told(b, words)) {
    if (!text) continue;
    all++;
    const left = count.get(text) ?? 0;
    if (left) both++;
    count.set(text, left - 1);
  }
  return all ? (2 * both) / all : undefined;
}
/** The words say which one it is. Many have the same tag. */
const resembles = (a: Tree, b: Tree) =>
  likeness(a, b, true) ?? likeness(a, b, false) ?? 0;

const saysTheSame = (a: Tree, b: Tree) =>
  !a.children.length &&
  !b.children.length &&
  !!(a.words || a.code) &&
  a.words === b.words &&
  a.code === b.code;

/**
 * Finds which children of two versions of a container are the same, in their order: those that are
 * known already, then equal ones, then those that have the most in common.
 */
function alignChildren(before: Tree[], after: Tree[]) {
  const score = (a: Tree, b: Tree) => {
    if (a.twin || b.twin) return a.twin === b ? 100 : 0;
    if (a.all === b.all) return 10;
    // The same text in another element, such as a heading of another level.
    if (a.layer.name !== b.layer.name) return saysTheSame(a, b) ? 0.6 : 0;
    const like = resembles(a, b);
    // One with other things inside is another one, but a text can be a new text.
    if (!like && a.children.length && b.children.length)
      return a.own === b.own ? 0.1 : 0;
    return 0.1 + like;
  };
  let [head, tail] = [0, 0];
  const shorter = Math.min(before.length, after.length);
  const equal = (a: Tree, b: Tree) =>
    a.twin || b.twin ? a.twin === b : a.all === b.all;
  while (head < shorter && equal(before[head], after[head])) head++;
  while (
    tail < shorter - head &&
    equal(before.at(-1 - tail)!, after.at(-1 - tail)!)
  )
    tail++;
  for (let i = 0; i < head; i++) pairAll(before[i], after[i]);
  for (let i = 1; i <= tail; i++) pairAll(before.at(-i)!, after.at(-i)!);
  const olds = before.slice(head, before.length - tail);
  const news = after.slice(head, after.length - tail);
  const scores = olds.map((a) => news.map((b) => score(a, b)));
  const best = Array.from({ length: olds.length + 1 }, () =>
    new Array<number>(news.length + 1).fill(0),
  );
  for (let i = olds.length - 1; i >= 0; i--)
    for (let j = news.length - 1; j >= 0; j--)
      best[i][j] = Math.max(
        scores[i][j] && scores[i][j] + best[i + 1][j + 1],
        best[i + 1][j],
        best[i][j + 1],
      );
  for (let i = 0, j = 0; i < olds.length && j < news.length; )
    if (scores[i][j] && best[i][j] === scores[i][j] + best[i + 1][j + 1]) {
      const [a, b] = [olds[i++], news[j++]];
      pairAll(a, b);
    } else if (best[i][j] === best[i + 1][j]) i++;
    else j++;
}

const free = (trees: Tree[]) => trees.filter((t) => !t.twin);
/** Every tree inside of these, those that are further out first. */
const inside = (trees: Tree[]): Tree[] =>
  trees.flatMap((t) => [t, ...inside(t.children)]);

/** Pairs those that have the most in common, if that is at least the half. */
function pairAlike(
  before: Tree[],
  after: Tree[],
  like: (a: Tree, b: Tree) => number,
) {
  // It is about details of a screen that is new for the most part.
  if (before.length * after.length > 20_000) return;
  const found = before.flatMap((a) =>
    after.map((b) => ({ a, b, score: like(a, b) })),
  );
  found.sort((a, b) => b.score - a.score);
  for (const { a, b, score } of found)
    if (score >= 0.5 && !a.twin && !b.twin) pairAll(a, b);
}
const named = (a: Tree, b: Tree) =>
  a.layer.name === b.layer.name ? resembles(a, b) : 0;
/** The share of what is inside of two containers that is the same. */
function shared(a: Tree, b: Tree) {
  let both = 0;
  for (const tree of inside(a.children))
    for (let up = tree.twin?.parent; up; up = up.parent)
      if (up === b) {
        both++;
        break;
      }
  return both && (2 * both) / (a.size + b.size - 2);
}

/** What is between two containers that are the same: siblings, and one level more or less. */
function match(before: Tree[], after: Tree[]) {
  alignChildren(before, after);
  if (free(before).length && free(after).length) {
    // Others changed places and are different too.
    pairAlike(free(before), free(after), named);
    // Something new is around it, or what was around it is gone.
    pairAlike(free(before), free(inside(free(after))), named);
    pairAlike(free(inside(free(before))), free(after), named);
    // Another component around the same things.
    pairAlike(free(before), free(after), shared);
  }
  for (const { twin, children } of before)
    if (twin && after.includes(twin)) match(children, twin.children);
}

/** Finds the same layers in two versions of a file, also in other places. */
function findTwins(
  before: ReturnType<typeof plant>,
  after: ReturnType<typeof plant>,
) {
  /** The only tree that is like this. */
  const single = (trees: Tree[]) => {
    const found = new Map<number, Tree | undefined>();
    for (const tree of trees)
      found.set(tree.all, found.has(tree.all) ? undefined : tree);
    return found;
  };
  const [olds, news] = [single(before.every), single(after.every)];
  for (const a of before.every) {
    const b = olds.get(a.all) && news.get(a.all);
    if (b && !a.twin) pairAll(a, b);
  }
  // A container is where most of what it had is.
  const found: { a: Tree; b: Tree; score: number }[] = [];
  for (const a of before.every) {
    if (a.twin || !a.children.length) continue;
    const homes = new Map<Tree, number>();
    for (const { twin } of inside(a.children))
      for (let up = twin?.parent; up; up = up.parent)
        if (!up.twin && up.layer.name === a.layer.name)
          homes.set(up, (homes.get(up) ?? 0) + 1);
    for (const [b, both] of homes) {
      const score = (2 * both) / (a.size + b.size - 2);
      // Of two that fit, the one with the same tag.
      if (score >= 0.5)
        found.push({ a, b, score: score + (a.own === b.own ? 0.2 : 0) });
    }
  }
  found.sort((a, b) => b.score - a.score);
  for (const { a, b } of found) if (!a.twin && !b.twin) pair(a, b);
  match(before.roots, after.roots);
  // What is inside of a container that moved.
  for (const { twin, children } of before.every)
    if (twin && free(children).length) match(children, twin.children);
  // What is gone in one place and the same in another one was moved.
  const left = new Map<number, Tree[]>();
  for (const b of free(after.every))
    left.set(b.all, [...(left.get(b.all) ?? []), b]);
  for (const a of before.every) {
    if (a.twin) continue;
    const b = left.get(a.all)?.find((t) => !t.twin);
    if (b) pairAll(a, b);
  }
}

/** Whether a changed layer is another element now, such as `h4` for `h3`. */
export const isRetagged = ({ kind, before, after }: LayerChange) =>
  kind === "changed" && before!.name !== after!.name;

/** The closest layer around one that is in both versions. */
function around({ parent }: Tree) {
  while (parent && !parent.twin) parent = parent.parent;
  return parent;
}
/** The closest layers inside that are in both versions. */
const keptIn = (tree: Tree): Tree[] =>
  tree.children.flatMap((c) => (c.twin ? [c] : keptIn(c)));

const partOf = /^content\.\d+$/;
/**
 * How many texts, and pieces of code that show one, are before each layer in a container, and in
 * all of it. They are no layers themselves.
 */
function textsAround({ layer, children }: Tree) {
  const before = new Map<Tree, number>();
  const left = children.filter(isWithin);
  let count = 0;
  for (const { name, locked } of layer.fields) {
    if (!partOf.test(name)) continue;
    let isLayer = false;
    while (left.length && locked?.includes(left[0].layer.opening)) {
      before.set(left.shift()!, count);
      isLayer = true;
    }
    if (!isLayer) count++;
  }
  return { before, count };
}
/** Those that went past a text of their container. */
function pastTexts(after: Tree[]) {
  return after.flatMap((b) => {
    if (!b.twin) return [];
    const [was, is] = [textsAround(b.twin), textsAround(b)];
    // With another number of texts nobody can tell which one is which.
    if (!is.count || was.count !== is.count) return [];
    return b.children.filter((c) => {
      const old = c.twin && was.before.get(c.twin);
      const now = is.before.get(c);
      return old !== undefined && now !== undefined && old !== now;
    });
  });
}

/** Those that are not where they were, if as few as possible changed places. */
function moversOf(after: Tree[], order: Map<Tree, number>) {
  const moved = new Set(pastTexts(after));
  const places = new Map<Tree | undefined, Tree[]>();
  for (const b of after) {
    if (!b.twin || moved.has(b)) continue;
    const place = around(b);
    if (around(b.twin) !== place?.twin) moved.add(b);
    else places.set(place, [...(places.get(place) ?? []), b]);
  }
  for (const trees of places.values()) {
    const at = trees.map((b) => order.get(b.twin!)!);
    if (at.every((n, i) => !i || at[i - 1] < n)) continue;
    // The longest run that is still in order, the one with more inside if two are as long.
    const best: { score: number; previous: number }[] = [];
    at.forEach((n, i) => {
      let [score, previous] = [0, -1];
      for (let j = 0; j < i; j++)
        if (at[j] < n && best[j].score > score)
          [score, previous] = [best[j].score, j];
      best.push({ score: score + 1 + trees[i].size / 1e6, previous });
    });
    let last = 0;
    best.forEach(({ score }, i) => score > best[last].score && (last = i));
    const stays = new Set<Tree>();
    for (; last >= 0; last = best[last].previous) stays.add(trees[last]);
    for (const b of trees) if (!stays.has(b)) moved.add(b);
  }
  return moved;
}

const placed = (trees: readonly Tree[]) =>
  trees.filter((t) => t.layer.index !== undefined);
/** How many texts stood right before a layer, after the last one that is still there. */
function textsBefore(a: Tree, stays: (b: Tree) => boolean) {
  // `index` counts texts as well, which are no layers.
  const own = a.layer.index ?? 0;
  const earlier = placed(a.parent!.children).filter(
    (t) => t.layer.index! < own,
  );
  const isHere = (t: Tree) =>
    (t.twin ? [t] : keptIn(t)).some((k) => stays(k.twin!));
  const last = earlier.map(isHere).lastIndexOf(true);
  const from = last < 0 ? 0 : earlier[last].layer.index! + 1;
  return own - from - (earlier.length - 1 - last);
}
/** The texts of a container after its last layer. */
function textsAtEnd({ fields }: Layer) {
  const parts = fields.filter((f) => partOf.test(f.name));
  if (!parts.length)
    return fields.some((f) => f.name === "content" && f.value) ? 1 : 0;
  const isText = parts.map((f) => f.value !== undefined);
  return parts.length - 1 - isText.lastIndexOf(false);
}
/** The place behind so many texts, or behind those that are left of them. */
function afterTexts(
  home: Tree,
  from: number,
  texts: number,
  stays: (b: Tree) => boolean,
) {
  const at = new Map(placed(home.children).map((t) => [t.layer.index!, t]));
  const end = Math.max(-1, ...at.keys()) + 1 + textsAtEnd(home.layer);
  let place = from;
  for (let i = from; i < end && texts > 0; i++) {
    const tree = at.get(i);
    if (tree?.twin && stays(tree)) break;
    if (tree) continue;
    place = i + 1;
    texts--;
  }
  return place;
}

/**
 * The layers that are new, gone, somewhere else or different from an earlier version. One that is
 * new or gone stands for everything inside it that is not in both versions.
 */
export function layerChanges(
  before: readonly Layer[],
  after: readonly Layer[],
): LayerChange[] {
  if (before === after) return [];
  const numbers = new Map<string, number>();
  const [old, now] = [plant(before, numbers), plant(after, numbers)];
  findTwins(old, now);
  const order = new Map(old.every.map((t, i) => [t, i]));
  const moved = moversOf(now.every, order);

  /** The place in a container of now that one had, after the last of the earlier ones there. */
  const homeOf = (a: Tree, stays: (b: Tree) => boolean) => {
    const home = around(a)?.twin;
    if (!home) return undefined;
    const last = home.children
      .filter((b) => {
        const [first] = b.twin ? [b] : keptIn(b);
        return first && stays(first) && order.get(first.twin!)! < order.get(a)!;
      })
      .at(-1);
    const from = last ? last.layer.index! + 1 : 0;
    const texts = textsBefore(a, stays);
    return { node: home.layer.id, index: afterTexts(home, from, texts, stays) };
  };

  const gone = new Map<string, LayerChange[]>();
  const findGone = (trees: Tree[]) => {
    for (const a of trees) {
      const kept = a.twin ? [] : keptIn(a);
      const home = a.twin ? undefined : homeOf(a, () => true);
      if (home) {
        const list = gone.get(home.node) ?? [];
        gone.set(home.node, list);
        list.push({
          kind: "removed",
          ...home,
          before: a.layer,
          ...(kept.length && { open: true }),
        });
      }
      if (a.twin || kept.length) findGone(a.children);
    }
  };
  findGone(old.roots);

  const changes: LayerChange[] = [];
  const visit = (b: Tree) => {
    const { layer, twin } = b;
    const node = layer.id;
    if (twin) {
      const both = { node, before: twin.layer, after: layer };
      const isFull = [twin, b].some((t) => t.children.some(isWithin));
      const says = twin.words !== b.words;
      if (twin.own !== b.own || (!isFull && twin.code !== b.code))
        changes.push({
          kind: "changed",
          ...both,
          ...((says || !isFull) && { whole: true }),
        });
      if (moved.has(b))
        changes.push({
          kind: "moved",
          ...both,
          home: homeOf(twin, (t) => !moved.has(t)),
        });
    } else {
      const kept = keptIn(b);
      const wraps = kept.some((k) => around(k.twin!) === around(b)?.twin);
      changes.push({
        kind: wraps ? "wrapped" : "added",
        node,
        after: layer,
        ...(kept.length && !wraps && { open: true }),
      });
      if (!kept.length) return;
    }
    b.children.forEach(visit);
    changes.push(...(gone.get(node) ?? []));
  };
  now.roots.forEach(visit);
  return changes;
}
