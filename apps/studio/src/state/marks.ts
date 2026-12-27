import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Layer, Model } from "../../../../tooling/catalog";
import { matchLayers } from "../client/match";
import { layerChanges, type LayerChange } from "./compare";
import { viewOf } from "./component";
import { readModel } from "./html";
import { load, save } from "./persist";
import { getSession, holderOf, useStudio } from "./store";

export type Mark = Exclude<LayerChange["kind"], "removed">;
type Marks = ReadonlyMap<string, Mark>;
/**
 * What a change is about, which stays the same while the draft goes on. Its place does not: the ID
 * of a layer is another one as soon as something before it comes or goes.
 */
export const subjectOf = ({ kind, before, node }: LayerChange) =>
  before ? `${kind} ${before.id}` : `new ${node}`;
/** Which layers of a version are new or differ from an earlier one. */
export const changedLayers = (
  before: readonly Layer[],
  after: readonly Layer[],
): Marks => marksOf(layerChanges(before, after));
const marksOf = (changes: readonly LayerChange[]): Marks =>
  new Map(
    changes.flatMap(({ kind, node }): [string, Mark][] =>
      kind === "removed" ? [] : [[node, kind]],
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
type Versions = {
  before: readonly Layer[];
  after: readonly Layer[];
  changes: LayerChange[];
};
let latest: Versions | undefined;
/** The versions that a change is between, with the others between them. */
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
    const found = changes.filter((c) => c.before?.id === id);
    // One layer can be changed and moved. The other of the two is not the same.
    const known = was.changes.filter((c) => c.before === change.before);
    return (
      found.find((c) => c.kind === change.kind) ??
      found.find((c) => known.every(({ kind }) => kind !== c.kind))
    );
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
