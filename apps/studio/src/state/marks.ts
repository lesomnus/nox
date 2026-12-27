import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Layer, Model } from "../../../../tooling/catalog";
import { layerChanges, type LayerChange } from "./compare";
import { viewOf } from "./component";
import { readModel } from "./html";
import { load, save } from "./persist";
import { getSession, holderOf, useStudio } from "./store";

export type Mark = Exclude<LayerChange["kind"], "removed">;
type Marks = ReadonlyMap<string, Mark>;
/** Several that are gone can have been in the same place. */
export const keyOf = ({ kind, node, before }: LayerChange) =>
  kind === "removed" ? `${kind} ${node} ${before!.id}` : `${kind} ${node}`;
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
let latest: { before?: object; after?: object; changes: LayerChange[] } = {
  changes: none,
};
function changesOf(before: Model, after: Model) {
  if (latest.before !== before.layers || latest.after !== after.layers)
    latest = {
      before: before.layers,
      after: after.layers,
      changes: layerChanges(before.layers, after.layers),
    };
  return latest.changes;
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
  return base ? changesOf(viewOf(base, focus), model) : none;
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
