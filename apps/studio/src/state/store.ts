import { useSyncExternalStore, type ComponentType } from "react";
import type { Command, Layer, Model } from "../../../../tooling/catalog";
import { stageMove, type StagedMove } from "./tree";

export type ScreenModule = { default: ComponentType; __nox: Model };
export type Mode = "design" | "preview";
type History = { undo: boolean; redo: boolean; revision: string };
export type StudioState = {
  Screen: ComponentType;
  model: Model;
  selected: string;
  mode: Mode;
  /** A sibling move shown on the canvas and in Layers before the file changes. */
  staged?: StagedMove;
  sending: boolean;
  history?: History;
  error: string;
};

let state: StudioState;
const listeners = new Set<() => void>();
export const getState = () => state;
export function setState(patch: Partial<StudioState>) {
  state = { ...state, ...patch };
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
export const activeLayer = (s: StudioState): Layer | undefined => {
  const layers = layersOf(s);
  return layers.find((l) => l.id === s.selected) ?? layers[0];
};
export const isBusy = (s: StudioState) => s.sending || !!s.staged;
const current = (s: StudioState) =>
  s.history?.revision === s.model.revision ? s.history : undefined;
export const canUndo = (s: StudioState) => !!current(s)?.undo;
export const canRedo = (s: StudioState) => !!current(s)?.redo;

/** Show a screen delivered by Vite, on load and after each file change. */
export function showScreen({ default: Screen, __nox: model }: ScreenModule) {
  if (!state) {
    state = {
      Screen,
      model,
      selected: "",
      mode: "design",
      sending: false,
      error: "",
    };
    return;
  }
  const { staged, selected } = state;
  // Node IDs follow source positions. Keep a moved layer selected in its new
  // position and never replay the staged move on a fresh module.
  const index = staged?.next.findIndex((l) => l.id === selected) ?? -1;
  const moved =
    index >= 0 && model.layers.length === staged?.next.length
      ? model.layers[index].id
      : selected;
  setState({ Screen, model, staged: undefined, selected: moved });
}

export const select = (selected: string) => setState({ selected });
export const setMode = (mode: Mode) => setState({ mode });

export async function send(command: Command) {
  if (state.sending) return;
  setState({ sending: true, error: "" });
  try {
    const response = await fetch("/__nox/edit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(command),
    });
    if (!response.ok) throw new Error(await response.text());
    const history: History = await response.json();
    setState({ history });
    // Identical siblings can swap without changing the file or triggering HMR.
    if (command.type === "move" && history.revision === command.revision)
      setState({ staged: undefined });
  } catch (e) {
    setState({
      staged: undefined,
      error: e instanceof Error ? e.message : "Edit failed",
    });
  } finally {
    setState({ sending: false });
  }
}

export function move(id: string, to: string) {
  if (isBusy(state)) return;
  setState({ staged: stageMove(state.model.layers, id, to) });
  return send({ type: "move", id, to, revision: state.model.revision });
}
export const undo = () =>
  canUndo(state) && send({ type: "undo", revision: state.model.revision });
export const redo = () =>
  canRedo(state) && send({ type: "redo", revision: state.model.revision });
