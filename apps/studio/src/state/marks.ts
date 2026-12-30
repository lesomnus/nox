import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Layer, Model } from "../../../../tooling/catalog";
import { matchLayers } from "../client/match";
import { layerChanges, type LayerChange } from "./compare";
import { appProject } from "./app";
import { componentNamed, screenOf, viewOf } from "./component";
import {
  changeKey,
  changesElsewhere,
  type Elsewhere,
  type FileVersions,
} from "./elsewhere";
import {
  isActive,
  working,
  type ServerState,
  type TaskWithDrafts,
} from "../client/state";
import { isModule, isSheet } from "../source/sheet-names";
import { readModel } from "./html";
import { load, save } from "./persist";
import { ruleChanges, ruleWords } from "./rule-changes";
import {
  classesOfTag,
  literalClasses,
  usePlainSheets,
  type PlainSheet,
} from "./sheets";
import { getSession, holderOf, useStudio, wholeModel } from "./store";

export type Mark = Exclude<LayerChange["kind"], "removed">;
type Marks = ReadonlyMap<string, Mark>;
export { changeKey as subjectOf };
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

/** The same for any change that has a mark. */
export function sameMark(change: Marked, changes: readonly Marked[]) {
  if (isElsewhere(change))
    return changes.find((c): c is Elsewhere => markKey(c) === change.key);
  return sameChange(
    change,
    changes.filter((c): c is LayerChange => !isElsewhere(c)),
  );
}

/** What the open task of an AI session changed on the canvas so far. */
export function useMarks(): Marks {
  const changes = useLayerChanges();
  const elsewhere = useElsewhere();
  return useMemo(
    () =>
      new Map([
        ...elsewhere.flatMap(({ nodes }) =>
          nodes.map((node): [string, Mark] => [node, "changed"]),
        ),
        ...marksOf(changes),
      ]),
    [changes, elsewhere],
  );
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

/** What to show on the canvas, in the order of its marks. */
export type Marked = LayerChange | Elsewhere;
export const isElsewhere = (change: Marked): change is Elsewhere =>
  change.kind === "inside" || change.kind === "rule";
export const markKey = (change: Marked) =>
  isElsewhere(change) ? change.key : changeKey(change);
/** The layers that a mark is on. */
export const nodesOfMark = (change: Marked) =>
  isElsewhere(change) ? change.nodes : [change.node];
export function useMarked(): readonly Marked[] {
  const changes = useLayerChanges();
  const elsewhere = useElsewhere();
  return useMemo(() => [...changes, ...elsewhere], [changes, elsewhere]);
}

const nowhere: Elsewhere[] = [];
/** The draft that the canvas shows: the one that has the open file, or else the last one. */
export function useDraft() {
  const held = useStudio((s) => holderOf(s)?.task?.id);
  const state = useSyncExternalStore(
    (notify) => getSession().client.listen(notify),
    () => getSession().client.state,
  );
  const drafts = state?.tasks.filter(
    (t) => isActive(t) && t.by.kind === "ai" && t.drafts.length > 0,
  );
  const task = drafts?.find((t) => t.id === held) ?? drafts?.at(-1);
  return state && task ? { state, task } : undefined;
}
// The models of the files of a draft that are not open, by document and revision. Only the edit server
// reads code. A draft has few files, and few of their versions are of interest.
const models = new Map<string, Model>();
const asked = new Set<string>();
let arrived = 0;
let missing = 0;
/** Whether models are on their way, without which a change elsewhere can seem to be gone. */
export const modelsMissing = () => missing > 0;
const waiters = new Set<() => void>();
const onModel = (notify: () => void) => {
  waiters.add(notify);
  return () => void waiters.delete(notify);
};
function modelOf(
  op: "document.read" | "document.preview",
  document: string,
  revision: string,
) {
  const key = `${document}@${revision}`;
  const model = models.get(key);
  if (model || asked.has(key)) return model;
  if (asked.size > 100) {
    asked.clear();
    models.clear();
  }
  asked.add(key);
  missing++;
  const done = () => {
    missing--;
    arrived++;
    for (const notify of waiters) notify();
  };
  const { client } = getSession();
  const read =
    op === "document.read"
      ? client.call(op, { document }).then((r) => r.document)
      : client.call(op, { document });
  read.then(
    ({ revision, model, source }) => {
      models.set(`${document}@${revision}`, readModel(model, source));
      done();
    },
    // The marks are only hints, and the next version asks again.
    done,
  );
}
function filesOf(
  state: ServerState,
  drafts: readonly { document: string }[],
): (FileVersions & { document: string })[] {
  return drafts.flatMap(({ document }) => {
    const [base, now] = [state.documents[document], working(state, document)];
    if (!base || !now) return [];
    const { path } = base;
    return [{ document, path, before: base, after: now }];
  });
}
/** What a draft changed in style sheets, in words, by the path of the file. */
export function useRuleWords(task: TaskWithDrafts) {
  const { state } = getSession().client;
  const { drafts } = task;
  return useMemo(
    () =>
      new Map(
        (state ? filesOf(state, drafts) : [])
          .filter((f) => isSheet(f.path))
          .map(({ path, before, after }) => [
            path,
            ruleChanges(before.source, after.source, path).map(ruleWords),
          ]),
      ),
    [state, drafts],
  );
}

export type LayerVersions = {
  changes: readonly LayerChange[];
  before: readonly Layer[];
  after: readonly Layer[];
};
/**
 * The changes of layers in the screens and components of a draft, by the path of the file. They are
 * those that have marks, and there is none for a file whose models are still on their way.
 */
export function useDraftLayers({
  drafts,
}: TaskWithDrafts): ReadonlyMap<string, LayerVersions> {
  const { state } = getSession().client;
  const count = useSyncExternalStore(onModel, () => arrived);
  const files = (state ? filesOf(state, drafts) : []).filter((f) =>
    /\.[jt]sx$/.test(f.path),
  );
  const versions = files.map(({ document, path }) => ({
    path,
    ...{ document, base: state!.documents[document].revision },
    now: working(state!, document)!.revision,
  }));
  return useMemo(() => {
    const found = new Map<string, LayerVersions>();
    for (const { path, document, base, now } of versions) {
      const before = modelOf("document.read", document, base)?.layers;
      const after = modelOf("document.preview", document, now)?.layers;
      if (before && after)
        found.set(path, {
          ...{ before, after },
          changes: layerChanges(before, after),
        });
    }
    return found;
  }, [JSON.stringify(versions), count]);
}

let last: { from: readonly unknown[]; found: Elsewhere[] } = {
  from: [],
  found: nowhere,
};
/** What the draft changed in the components and the style sheets that the canvas shows. */
export function useElsewhere(): readonly Elsewhere[] {
  const draft = useDraft();
  const view = useStudio((s) => s.model);
  const source = useStudio((s) => s.source);
  const component = useStudio((s) => s.component);
  const shows = useStudio((s) => s.shows);
  const count = useSyncExternalStore(onModel, () => arrived);
  const documents = draft?.state.documents;
  const plain = usePlainSheets(
    !!draft?.task.drafts.some(({ document }) => {
      const path = documents?.[document]?.path;
      return isSheet(path) && !isModule(path);
    }),
  );
  if (!draft) return nowhere;
  const { state, task } = draft;
  const whole = wholeModel();
  const versions = task.drafts.map(({ document }) =>
    [
      document,
      state.documents[document]?.revision,
      working(state, document)?.revision,
    ].join(" "),
  );
  const saved = state.documents[getSession().document]?.revision;
  const base = saved ? baseOf(saved) : undefined;
  const from = [versions.join(), base, count, whole, view, source, plain];
  if (from.some((part, i) => part !== last.from[i]))
    last = { from, found: findElsewhere() };
  return last.found;

  function findElsewhere() {
    const all = filesOf(state, task.drafts);
    const files = all
      .filter((f) => /\.[jt]sx$/.test(f.path) && f.path !== view.file)
      .map(({ document, path, before, after }): FileVersions => {
        const { revision } = state.documents[document];
        const now = working(state, document)!.revision;
        return {
          path,
          before: {
            source: before.source,
            model: modelOf("document.read", document, revision),
          },
          after: {
            source: after.source,
            model: modelOf("document.preview", document, now),
          },
        };
      });
    // The canvas can be a step behind.
    const now = { source, model: whole };
    const own = all.find((f) => f.path === view.file);
    files.push({
      path: view.file,
      before: own ? { ...own.before, model: base } : now,
      after: now,
    });
    return changesElsewhere({
      ...{ view, files, project: appProject() },
      sheets: all.filter((f) => isSheet(f.path)),
      open: component
        ? componentNamed(whole, component)
        : screenOf(whole, shows),
      classesOf: (layer, file) => classesOf(layer, file, plain),
    });
  }
}
function classesOf(
  layer: Layer,
  { path, after }: FileVersions,
  plain: readonly PlainSheet[] = [],
) {
  const names = plain.length ? literalClasses(layer) : [];
  return [
    ...classesOfTag(layer.opening, after.source, path),
    ...plain.flatMap((sheet) =>
      names.map((name) => ({ path: sheet.path, name })),
    ),
  ];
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
