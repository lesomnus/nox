import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Layer, Model } from "../../../../tooling/catalog";
import { readModel } from "./html";
import { load, save } from "./persist";
import { getSession, holderOf, useStudio } from "./store";
import { subtreeEnd } from "./tree";

export type Mark = "added" | "changed";
type Marks = ReadonlyMap<string, Mark>;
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
 * Which layers of a version are new or differ from an earlier one. A new layer stands for
 * everything inside it.
 */
export function changedLayers(
  before: readonly Layer[],
  after: readonly Layer[],
): Marks {
  const marks = new Map<string, Mark>();
  const compare = (old: Tree[], now: Tree[]) => {
    const equal = common(old, now, (a, b) => a.all === b.all);
    const kept = new Set(equal.flat());
    const rest = (trees: Tree[]) => trees.filter((t) => !kept.has(t));
    const pairs = common(
      rest(old),
      rest(now),
      (a, b) => a.layer.name === b.layer.name,
    );
    const known = new Set(pairs.map(([, b]) => b));
    for (const [a, b] of pairs) {
      if (a.own !== b.own) marks.set(b.layer.id, "changed");
      compare(a.children, b.children);
    }
    for (const tree of rest(now))
      if (!known.has(tree)) marks.set(tree.layer.id, "added");
  };
  compare(plant(before), plant(after));
  return marks;
}

const none: Marks = new Map();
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

/** What the open task of an AI session changed on the canvas so far. */
export function useMarks(): Marks {
  const model = useStudio((s) => s.model);
  const revision = useStudio((s) =>
    holderOf(s)?.kind === "ai" ? s.edit.savedRevision : "",
  );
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
  return useMemo(
    () => (base ? changedLayers(base.layers, model.layers) : none),
    [base, model],
  );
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
