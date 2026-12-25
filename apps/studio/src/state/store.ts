import { useSyncExternalStore, type ComponentType } from "react";
import type { Layer, Model } from "../../../../tooling/catalog";
import { clearPreview, previewProps } from "../canvas/preview";
import type { PanelSlot } from "../panels/registry";
import { engine, type Edit } from "./engine";
import { load, save } from "./persist";
import {
  followLayer,
  indexOf,
  parentOf,
  stageMove,
  subtreeEnd,
  type StagedMove,
} from "./tree";

export type ScreenModule = { default: ComponentType; __nox: Model };
export type Mode = "design" | "preview";
export type View = { x: number; y: number; zoom: number };
export type Rect = { x: number; y: number; width: number; height: number };
export type Value = string | number | boolean;
type History = { undo: boolean; redo: boolean; revision: string };
export type Drag =
  /** A size, spacing or position drag of the selection. An empty label hides the pointer badge. */
  | {
      kind: "value";
      label: string;
      part?: string;
      values: Record<string, Value>;
    }
  | { kind: "move"; id: string; line?: Rect; to?: string }
  | { kind: "insert"; name: string; parent?: string; line?: Rect };
export type PanelState = { size: number; open: boolean; tab: string };
export type StudioState = {
  Screen: ComponentType;
  model: Model;
  source: string;
  /** Empty when nothing is selected. */
  selected: string;
  /** Which rendered copy was picked when one element renders several times. */
  instance: number;
  hovered: string;
  mode: Mode;
  view: View;
  /** Set once the canvas has fitted or restored its view. */
  viewReady: boolean;
  frameWidth: number;
  panels: Record<PanelSlot, PanelState>;
  dialog?: "help" | "insert";
  /** Layer whose text is being edited on the canvas. */
  editing?: string;
  drag?: Drag;
  /** Property values being written, shown before the file is reloaded. */
  pending?: { id: string; values: Record<string, Value> };
  /** A sibling move shown on the canvas and in Layers before the file changes. */
  staged?: StagedMove;
  sending: boolean;
  history?: History;
  notice?: { tone: "error" | "info"; text: string };
};

let state: StudioState;
const listeners = new Set<() => void>();
export const getState = () => state;
export function setState(patch: Partial<StudioState>) {
  const before = state;
  state = { ...state, ...patch };
  if (
    patch.view ||
    patch.frameWidth ||
    patch.panels ||
    patch.selected !== undefined
  )
    persist(before);
  for (const notify of listeners) notify();
}
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};
/** Selectors must return a stable value for an unchanged state. */
export function useStudio<T>(select: (state: StudioState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}

export const layersOf = (s: StudioState): Layer[] =>
  s.staged?.next ?? s.model.layers;
export const layerById = (s: StudioState, id: string): Layer | undefined =>
  layersOf(s).find((l) => l.id === id);
export const activeLayer = (s: StudioState) => layerById(s, s.selected);
export const isBusy = (s: StudioState) => s.sending || !!s.staged;
const current = (s: StudioState) =>
  s.sending || s.history?.revision === s.model.revision ? s.history : undefined;
export const canUndo = (s: StudioState) => !!current(s)?.undo;
export const canRedo = (s: StudioState) => !!current(s)?.redo;

type SavedScreen = {
  view: View;
  frameWidth: number;
  selected: string;
  name: string;
};
function persist(before: StudioState) {
  if (state.panels !== before.panels) save("panels", state.panels);
  const { view, viewReady, frameWidth, selected } = state;
  save("screen:" + state.model.file, {
    view: viewReady ? view : undefined,
    frameWidth,
    selected,
    name: activeLayer(state)?.name,
  });
}
const number = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;
function restorePanels(): StudioState["panels"] {
  const saved = load<StudioState["panels"]>("panels");
  const panel = (
    slot: PanelSlot,
    size: number,
    open: boolean,
    tab: string,
  ) => ({
    size: number(saved[slot]?.size, size),
    open:
      slot === "bottom" || slot === "aside"
        ? !!(saved[slot]?.open ?? open)
        : true,
    tab: String(saved[slot]?.tab ?? tab),
  });
  return {
    left: panel("left", 248, true, "layers"),
    right: panel("right", 272, true, "design"),
    bottom: panel("bottom", 220, false, "code"),
    aside: panel("aside", 320, false, ""),
  };
}

// Revisions produced by our own property edits. IDs are stable between them,
// so an edit that started on one of these can continue from the last.
let own: string[] = [];
const waiting = new Map<string, () => void>();
let selectNext: ((layers: Layer[]) => string) | undefined;

/** Show a screen delivered by Vite, on load and after each file change. */
export function showScreen({ default: Screen, __nox: model }: ScreenModule) {
  if (!state) {
    const saved = load<SavedScreen>("screen:" + model.file);
    const selected = model.layers.find(
      (l) => l.id === saved.selected && l.name === saved.name,
    );
    const { x, y, zoom } = saved.view ?? {};
    const restored = [x, y, zoom].every(Number.isFinite) && !!zoom;
    state = {
      Screen,
      model,
      source: "",
      selected: selected?.id ?? "",
      instance: 0,
      hovered: "",
      mode: "design",
      view: restored ? saved.view! : { x: 0, y: 0, zoom: 1 },
      viewReady: restored,
      frameWidth: number(saved.frameWidth, 480),
      panels: restorePanels(),
      sending: false,
    };
    own = [model.revision];
    return;
  }
  const { staged, selected } = state;
  const external = !state.sending && !own.includes(model.revision);
  const index = staged ? indexOf(staged.next, selected) : -1;
  const next = selectNext
    ? selectNext(model.layers)
    : staged && index >= 0 && model.layers.length === staged.next.length
      ? model.layers[index].id
      : followLayer(state.model.layers, model.layers, selected);
  selectNext = undefined;
  if (external) own = [model.revision];
  setState({
    Screen,
    model,
    // Never replay a staged move on a fresh module.
    staged: undefined,
    selected: next,
    hovered: "",
    editing: external ? undefined : state.editing,
    ...(external && {
      notice: {
        tone: "info",
        text: `${model.file} changed on disk. Showing the latest version.`,
      },
    }),
  });
  waiting.get(model.revision)?.();
}
export const showSource = (source: string) => setState({ source });

export const select = (selected: string, instance = 0) => {
  if (selected !== state.selected || instance !== state.instance)
    setState({ selected, instance, editing: undefined });
};
export const hover = (hovered: string) => {
  if (hovered !== state.hovered) setState({ hovered });
};
export const setMode = (mode: Mode) => {
  if (mode !== state.mode) setState({ mode, hovered: "", editing: undefined });
};
export const setPanel = (slot: PanelSlot, patch: Partial<PanelState>) =>
  setState({
    panels: { ...state.panels, [slot]: { ...state.panels[slot], ...patch } },
  });
export const notify = (text: string, tone: "error" | "info" = "info") =>
  setState({ notice: { tone, text } });

async function post(edit: Edit, revision: string): Promise<History> {
  const response = await fetch("/__nox/edit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...edit, revision }),
  });
  if (!response.ok) throw new Error((await response.text()) || "Edit failed");
  return response.json();
}
// The dev server's file watcher ignores a change that follows another within
// 50 ms, which would leave the canvas on the earlier one.
const writeInterval = 100;
let lastWrite = 0;
async function settle() {
  const wait = lastWrite + writeInterval - performance.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}
/** Resolve when Vite has delivered the revision to the canvas. */
function arrival(revision: string) {
  if (state.model.revision === revision) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      waiting.delete(revision);
      resolve();
    };
    const timer = window.setTimeout(done, 2000);
    waiting.set(revision, done);
  });
}

// Edits run one at a time, each based on the revision the previous one wrote.
let queue: Promise<unknown> = Promise.resolve();
type Options = {
  revision?: string;
  select?: (layers: Layer[]) => string;
};
function run(
  plan: () => Edit[],
  { revision, select }: Options = {},
): Promise<boolean> {
  const task = async () => {
    const edits = plan();
    if (!edits.length) {
      clearPreview();
      return false;
    }
    const base = revision ?? state.model.revision;
    let at = own.includes(base) ? own.at(-1)! : base;
    const started = at;
    const { notice } = state;
    setState({
      sending: true,
      notice: notice?.tone === "error" ? undefined : notice,
    });
    try {
      selectNext = select;
      let history: History | undefined;
      for (const edit of edits) {
        await settle();
        history = await post(edit, at);
        lastWrite = performance.now();
        const stable = edit.type === "set" || edit.type === "batch";
        own = stable ? [...own, history.revision] : [history.revision];
        at = history.revision;
        setState({ history });
        await arrival(at);
      }
      trackGroup(edits, started, at);
      if (state.model.revision !== at)
        notify(
          "Saved, but the canvas did not refresh. Reload the page to see it.",
          "error",
        );
      return true;
    } catch (e) {
      const text = e instanceof Error ? e.message : "Edit failed";
      setState({ notice: { tone: "error", text }, drag: undefined });
      return false;
    } finally {
      selectNext = undefined;
      clearPreview();
      setState({ sending: false, staged: undefined, pending: undefined });
    }
  };
  const result = queue.then(task);
  queue = result;
  return result;
}

// Without a batch command, a corner drag writes two properties in a row. Undo
// and redo treat those writes as the single step the designer made.
let groups: { from: string; to: string; count: number }[] = [];
function trackGroup(edits: Edit[], from: string, to: string) {
  if (edits[0].type === "undo" || edits[0].type === "redo") return;
  groups = groups.filter((g) => g.from !== from);
  if (edits.length > 1) groups.push({ from, to, count: edits.length });
}
export const undo = () =>
  run(() => {
    if (!canUndo(state)) return [];
    const group = [...groups]
      .reverse()
      .find((g) => g.to === state.history?.revision);
    return Array.from({ length: group?.count ?? 1 }, () => ({ type: "undo" }));
  });
export const redo = () =>
  run(() => {
    if (!canRedo(state)) return [];
    const group = [...groups]
      .reverse()
      .find((g) => g.from === state.history?.revision);
    return Array.from({ length: group?.count ?? 1 }, () => ({ type: "redo" }));
  });

/** Write properties of one element as a single undo step. */
export function setProps(
  id: string,
  values: Record<string, Value>,
  revision = state.model.revision,
) {
  const layer = layerById(state, id);
  const changed = Object.entries(values).filter(([name, value]) => {
    const field = layer?.fields.find((f) => f.name === name);
    return field && !field.locked && field.value !== value;
  });
  // Keep the result on screen while the file is written and reloaded.
  if (changed.length) {
    const values = Object.fromEntries(changed);
    previewProps(id, values);
    setState({ pending: { id, values } });
  }
  const edits = changed.map(
    ([name, value]) => ({ type: "set", id, name, value }) as const,
  );
  return run(
    () =>
      engine.batch && edits.length > 1
        ? [{ type: "batch", commands: edits }]
        : edits,
    { revision },
  );
}

/** Move a layer to the position of a sibling. */
export function move(id: string, to: string) {
  if (isBusy(state) || id === to) return;
  setState({ staged: stageMove(state.model.layers, id, to) });
  return run(() => [{ type: "move", id, to }]);
}

/** Add a preset to a container and select it. */
export function insert(parent: string, name: string, index?: number) {
  const { layers } = state.model;
  const at = indexOf(layers, parent);
  if (at < 0) return;
  if (engine.insertAt && index !== undefined)
    return run(() => [{ type: "insert", id: parent, name, index }]);
  const end = subtreeEnd(layers, at);
  return run(() => [{ type: "insert", id: parent, name }], {
    select: (next) => next[end]?.id ?? "",
  });
}

/** Structure edits that wait for engine support. */
export function restructure(type: "remove" | "duplicate", id: string) {
  if (!engine[type]) {
    notify(
      type === "remove"
        ? "Deleting layers is not supported yet. Remove the element in code."
        : "Duplicating layers is not supported yet.",
    );
    return;
  }
  const parent = parentOf(state.model.layers, id)?.id ?? "";
  return run(() => [{ type, id }], {
    select: type === "remove" ? () => parent : undefined,
  });
}
