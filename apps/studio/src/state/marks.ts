import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Layer, Model } from "../../../../tooling/catalog";
import { matchLayers } from "../client/match";
import { viewOf } from "./component";
import { readModel } from "./html";
import { load, save } from "./persist";
import { getSession, holderOf, useStudio } from "./store";
import { subtreeEnd } from "./tree";

export type Mark = "added" | "changed";
type Marks = ReadonlyMap<string, Mark>;
/** One layer that a draft is different in. */
export type LayerChange = {
  kind: "added" | "changed" | "moved" | "removed";
  /** The layer now, or the one around the place where it was. */
  node: string;
  before?: Layer;
  after?: Layer;
  /** Where a removed one was among the children of `node`. */
  index?: number;
  /** Where a moved one was: the container as it is called now, and the place in it. */
  home?: { node: string; index: number };
};
/**
 * What a change is about, which stays the same while the draft goes on. Its place does not: the ID
 * of a layer is another one as soon as something before it comes or goes.
 */
export const subjectOf = ({ before, node }: LayerChange) =>
  before ? `was ${before.id}` : `new ${node}`;
type Tree = { layer: Layer; own: string; all: string; children: Tree[] };

/** The layers as trees, each with its own text and that of everything inside. */
function plant(layers: readonly Layer[]): Tree[] {
  const trees: Tree[] = [];
  for (let i = 0; i < layers.length; i = subtreeEnd(layers, i)) {
    const layer = layers[i];
    const children = plant(layers.slice(i + 1, subtreeEnd(layers, i)));
    const content = layer.fields.find((f) => f.name === "content")?.value;
    const own = `${layer.opening}\0${content ?? ""}`;
    const all = `(${own}${children.map((c) => c.all).join("")})`;
    trees.push({ layer, own, all, children });
  }
  return trees;
}

/** Pairs of equal items in the same order, as many as possible. */
function common<T>(before: T[], after: T[], same: (a: T, b: T) => boolean) {
  const best = Array.from({ length: before.length + 1 }, () =>
    new Array<number>(after.length + 1).fill(0),
  );
  for (let i = before.length - 1; i >= 0; i--)
    for (let j = after.length - 1; j >= 0; j--)
      best[i][j] = same(before[i], after[j])
        ? best[i + 1][j + 1] + 1
        : Math.max(best[i + 1][j], best[i][j + 1]);
  const pairs: [T, T][] = [];
  for (let i = 0, j = 0; i < before.length && j < after.length; )
    if (same(before[i], after[j])) pairs.push([before[i++], after[j++]]);
    else if (best[i + 1][j] >= best[i][j + 1]) i++;
    else j++;
  return pairs;
}

/**
 * The layers that are new, gone or different from an earlier version. One that is new or gone
 * stands for everything inside it.
 */
export function layerChanges(
  before: readonly Layer[],
  after: readonly Layer[],
): LayerChange[] {
  const changes: LayerChange[] = [];
  const texts = new Map<LayerChange, string>();
  const compare = (old: Tree[], now: Tree[], around?: Layer) => {
    const equal = common(old, now, (a, b) => a.all === b.all);
    const kept = new Set(equal.flat());
    const rest = (trees: Tree[]) => trees.filter((t) => !kept.has(t));
    const pairs = common(
      rest(old),
      rest(now),
      (a, b) => a.layer.name === b.layer.name,
    );
    const known = new Set(pairs.flat());
    const partner = new Map([...equal, ...pairs]);
    /** The place after the last of its earlier siblings that `stays`. */
    const placeOf = (i: number, stays: (tree: Tree) => boolean) => {
      const sibling = old
        .slice(0, i)
        .filter((t) => partner.has(t) && stays(t))
        .at(-1);
      const last = sibling && partner.get(sibling)!.layer.index;
      return last === undefined ? 0 : last + 1;
    };
    const moves = ([a, b]: [Tree, Tree]) => a.own === b.own && a.all === b.all;
    const moved = new Set(pairs.filter(moves).map(([a]) => a));
    for (const [a, b] of pairs) {
      // Two that are equal and not in the same order have changed places.
      if (a.own !== b.own || a.all === b.all)
        changes.push({
          kind: a.own === b.own ? "moved" : "changed",
          node: b.layer.id,
          before: a.layer,
          after: b.layer,
          ...(moved.has(a) &&
            around && {
              home: {
                node: around.id,
                index: placeOf(old.indexOf(a), (t) => !moved.has(t)),
              },
            }),
        });
      compare(a.children, b.children, b.layer);
    }
    for (const tree of rest(now)) {
      if (known.has(tree)) continue;
      const { layer } = tree;
      const change = { kind: "added", node: layer.id, after: layer } as const;
      changes.push(change);
      texts.set(change, tree.all);
    }
    old.forEach((tree, i) => {
      if (kept.has(tree) || known.has(tree) || !around) return;
      const change: LayerChange = {
        kind: "removed",
        node: around.id,
        before: tree.layer,
        index: placeOf(i, () => true),
      };
      changes.push(change);
      texts.set(change, tree.all);
    });
  };
  compare(plant(before), plant(after));
  // What is gone in one place and the same in another one was moved.
  for (const gone of changes.filter((c) => c.kind === "removed")) {
    const found = changes.find(
      (c) => c.kind === "added" && texts.get(c) === texts.get(gone),
    );
    if (!found) continue;
    Object.assign(found, {
      kind: "moved",
      before: gone.before,
      home: { node: gone.node, index: gone.index },
    });
    changes.splice(changes.indexOf(gone), 1);
  }
  return changes;
}

/** Which layers of a version are new or differ from an earlier one. */
export const changedLayers = (
  before: readonly Layer[],
  after: readonly Layer[],
): Marks => marksOf(layerChanges(before, after));
const marksOf = (changes: readonly LayerChange[]): Marks =>
  new Map(
    changes.flatMap(({ kind, node }): [string, Mark][] =>
      kind === "removed"
        ? []
        : [[node, kind === "added" ? "added" : "changed"]],
    ),
  );

const none: LayerChange[] = [];
// The edit session forgets old versions, and has none after a reload.
const bases = new Map<string, Model>();
function baseOf(revision: string) {
  const model = bases.get(revision) ?? getSession().modelOf(revision);
  if (model) bases.set(revision, model);
  return model;
}
async function fetchBase() {
  const { client, document } = getSession();
  const read = await client.call("document.read", { document });
  const { revision, model, source } = read.document;
  bases.set(revision, readModel(model, source));
}

// Several places show the changes of the same two versions.
type Versions = { before: readonly Layer[]; after: readonly Layer[] };
let latest: (Versions & { changes: LayerChange[] }) | undefined;
/** The versions that a change is between. */
const versions = new WeakMap<LayerChange, Versions>();
export function changesOf(before: readonly Layer[], after: readonly Layer[]) {
  if (latest?.before !== before || latest.after !== after) {
    latest = { before, after, changes: layerChanges(before, after) };
    for (const change of latest.changes) versions.set(change, latest);
  }
  return latest.changes;
}
/** Whether the changes were compared yet. Without that, one that is missing may still be there. */
export const areKnown = (changes: readonly LayerChange[]) => changes !== none;

/** The same change in a later state of the draft, or undefined if it is gone. */
export function sameChange(
  change: LayerChange,
  changes: readonly LayerChange[],
) {
  if (!changes.length || changes.includes(change))
    return changes.length ? change : undefined;
  const was = versions.get(change);
  const is = versions.get(changes[0]);
  if (!was || !is) return undefined;
  const idIn = (id: string, from: readonly Layer[], to: readonly Layer[]) =>
    from === to ? id : matchLayers(from, to).get(id)?.to;
  if (change.before) {
    const id = idIn(change.before.id, was.before, is.before);
    return changes.find((c) => c.before?.id === id);
  }
  const id = idIn(change.node, was.after, is.after);
  return changes.find((c) => c.kind !== "removed" && c.node === id);
}

/** What the open task of an AI session changed on the canvas so far. */
export function useMarks(): Marks {
  const changes = useLayerChanges();
  return useMemo(() => marksOf(changes), [changes]);
}
export function useLayerChanges(): readonly LayerChange[] {
  const model = useStudio((s) => s.model);
  const revision = useStudio((s) =>
    holderOf(s)?.kind === "ai" ? s.edit.savedRevision : "",
  );
  const component = useStudio((s) => s.component);
  const shows = useStudio((s) => s.shows);
  const focus = { component, shows };
  const [, fetched] = useState(0);
  const base = revision ? baseOf(revision) : undefined;
  useEffect(() => {
    if (!revision || base) return;
    let active = true;
    fetchBase().then(
      () => active && fetched((n) => n + 1),
      // The highlight is only a hint.
      () => {},
    );
    return () => void (active = false);
  }, [revision, base]);
  return base ? changesOf(viewOf(base, focus).layers, model.layers) : none;
}

let shown: boolean | undefined;
const watchers = new Set<() => void>();
const subscribe = (notify: () => void) => {
  watchers.add(notify);
  return () => void watchers.delete(notify);
};
const areShown = () =>
  (shown ??= load<{ shown: boolean }>("marks").shown !== false);
/** Whether the canvas points at the changes of a draft. */
export const useMarksShown = () => useSyncExternalStore(subscribe, areShown);
export function toggleMarks() {
  shown = !areShown();
  save("marks", { shown });
  for (const notify of watchers) notify();
}
