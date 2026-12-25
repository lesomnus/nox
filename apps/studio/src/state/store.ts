import { useSyncExternalStore } from "react";
import {
  paletteItem,
  type EditCommand,
  type Layer,
  type Model,
} from "../../../../tooling/catalog";
import { clearPreview } from "../canvas/preview";
import { cancelGesture, gestureActive } from "../canvas/gesture";
import type {
  EditResult,
  EditSession,
  EditState,
  HistoryEntry,
  NodeCommand,
  RunningScreen,
  Task,
} from "../client";
import type { PanelSlot } from "../panels/registry";
import { load, save } from "./persist";
import {
  followLayer,
  indexOf,
  newLayer,
  parentOf,
  stageMove,
  type StagedMove,
} from "./tree";

export type Mode = "design" | "preview";
export type View = { x: number; y: number; zoom: number };
export type Rect = { x: number; y: number; width: number; height: number };
export type Value = string | number | boolean;
export type Drag =
  /** A size, spacing or position drag of the selection. An empty label hides the pointer badge. */
  | { kind: "value"; label: string; part?: string }
  /** `parent` is set when the element would leave its container. */
  | { kind: "move"; name: string; line?: Rect; parent?: string }
  /** `reason` tells why the container under the pointer refuses the element. */
  | {
      kind: "insert";
      name: string;
      parent?: string;
      line?: Rect;
      reason?: string;
    };
export type PanelState = { size: number; open: boolean; tab: string };
export type StudioState = {
  screen: RunningScreen;
  /** The layers and the text of the version on the canvas, which can be a draft. */
  model: Model;
  source: string;
  /** What the edit server knows about the file. It can be a step ahead of the canvas. */
  edit: EditState;
  /** Empty when nothing is selected. */
  selected: string;
  /** Which rendered copy was picked when one element renders several times. */
  instance: number;
  hovered: string;
  mode: Mode;
  /** Clicks reach the app while designing, for as long as Alt is held. */
  passing: boolean;
  view: View;
  /** Set once the canvas has fitted or restored its view. */
  viewReady: boolean;
  frameWidth: number;
  panels: Record<PanelSlot, PanelState>;
  dialog?: "help" | "insert" | "open";
  /** Layer whose text is being edited on the canvas. */
  editing?: string;
  drag?: Drag;
  /** A sibling move that the canvas does not show yet. */
  staged?: StagedMove;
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
export const subscribe = (notify: () => void) => {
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
export const isBusy = (s: StudioState) =>
  s.edit.busy || s.edit.overlay.length > 0;
export const canUndo = (s: StudioState) => s.edit.canUndo;
export const canRedo = (s: StudioState) => s.edit.canRedo;
/** The path of the screen in the workspace without its directories. */
export const nameOf = (file: string) => file.split("/").at(-1)!;

/** Values of a layer that are being changed and that `model` does not have yet. */
export function pendingValues(overlay: readonly NodeCommand[], id: string) {
  const values: Record<string, Value | undefined> = {};
  for (const command of overlay)
    if (command.id !== id) continue;
    else if (command.type === "set") values[command.name] = command.value;
    else if (command.type === "unset") values[command.name] = undefined;
  return values;
}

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
    aside: panel("aside", 340, false, "assistant"),
  };
}

/** Somebody else who has the open file, so that this page can only look. */
export type Holder = {
  kind: "ai" | "human";
  label: string;
  task?: Task;
  /** This page handed the file over, so it may take it back. */
  mine: boolean;
};
const holders = new WeakMap<EditState, Holder | null>();
function findHolder({ lease, pendingTask: task }: EditState): Holder | null {
  const { client } = session;
  if (task && task.actor !== client.session)
    return { ...task.by, task, mine: task.approver === client.session };
  if (!lease || lease.mine) return null;
  const owner = client.state?.sessions[lease.owner];
  return {
    kind: owner?.kind ?? "human",
    label: owner?.label ?? "Somebody",
    mine: false,
  };
}
export function holderOf({ edit }: StudioState): Holder | undefined {
  let holder = holders.get(edit);
  if (holder === undefined) holders.set(edit, (holder = findHolder(edit)));
  return holder ?? undefined;
}
/** Whether this page may not change the open file now. */
export const isLocked = (s: StudioState) => !!holderOf(s);
/** Tells why nothing happened, instead of trying an edit that has to fail. */
function refused() {
  const holder = holderOf(state);
  if (!holder) return false;
  const who = holder.kind === "ai" ? holder.label : "Another session";
  notify(
    holder.task?.state === "submitted" && holder.mine
      ? `Save or discard the changes of ${who} first.`
      : `${who} is editing this file. ${holder.mine ? "Stop it to take over." : "You can edit when it is done."}`,
  );
  return true;
}

let session: EditSession;
/** For what the state does not have, such as who else is connected. */
export const getSession = () => session;
// Counts selections made by hand, which win over the one an edit suggests.
let picks = 0;
// The selected layer with the version its ID belongs to. IDs are positions in one version, and
// the canvas moves through many of them.
let anchor = { id: "", revision: "" };

const staging = (
  { overlay }: EditState,
  { layers }: Model,
): StagedMove | undefined => {
  const [move] = overlay
    .flatMap((c) => (c.type === "move" && c.id !== c.to ? [c] : []))
    .slice(-1);
  if (!move) return;
  if (indexOf(layers, move.id) < 0 || indexOf(layers, move.to) < 0) return;
  return stageMove(layers, move.id, move.to);
};

/** Follow the edit server. Call it before the first `showScreen`. */
export function connect(edit: EditSession) {
  session = edit;
  const { client } = edit;
  edit.subscribe(() => {
    if (!state) return;
    const { conflict, error } = edit.getState();
    // The person holds the pointer, so tell them why the drag stops, not that a save failed.
    if ((conflict || error) && gestureActive()) {
      cancelGesture();
      edit.dismiss();
      if (error) notify(error.message);
      else notify("The file changed during the drag, so it was cancelled.");
    }
    const next = edit.getState();
    setState({ edit: next, staged: staging(next, state.model) });
    if (state.editing && isLocked(state)) setState({ editing: undefined });
  });
  client.listen((message) => {
    if (!state || message.type !== "event") return;
    if (message.event !== "document.changed") return;
    const { document, origin } = message.data;
    if (document.id !== edit.document) return;
    if ("session" in origin && origin.session === client.session) return;
    cancelGesture();
    clearPreview();
    // This page saved the result of an agent itself, which is no news.
    const own = client.state?.tasks.some(
      (t) =>
        "session" in origin &&
        t.actor === origin.session &&
        t.approver === client.session,
    );
    if (own) return setState({ editing: undefined });
    const file = nameOf(document.path);
    const who =
      "session" in origin && client.state?.sessions[origin.session]?.label;
    setState({
      editing: undefined,
      notice: {
        tone: "info",
        text: who
          ? `${who} changed ${file}. Showing the latest version.`
          : `${file} changed on disk. Showing the latest version.`,
      },
    });
  });
}

/** What the selected layer is called in the version on the canvas. */
function selectedIn(model: Model) {
  const { id, revision } = anchor;
  if (revision === model.revision) return id;
  if (session.connects(revision, model.revision))
    return session.resolve(id, revision, model.revision) ?? "";
  const before = state.model.revision;
  if (session.connects(before, model.revision))
    return session.resolve(state.selected, before, model.revision) ?? "";
  // The canvas can be faster than the answer to an edit. A drag only reorders.
  const index = state.staged ? indexOf(state.staged.next, state.selected) : -1;
  if (index >= 0 && model.layers.length === state.staged!.next.length)
    return model.layers[index].id;
  return followLayer(state.model.layers, model.layers, state.selected);
}

/** Show a version of the screen that is about to be, or already is, on the canvas. */
export function showScreen(screen: RunningScreen) {
  const { model, source } = screen;
  const edit = session.getState();
  if (!state) {
    const saved = load<SavedScreen>("screen:" + model.file);
    const selected = model.layers.find(
      (l) => l.id === saved.selected && l.name === saved.name,
    );
    const { x, y, zoom } = saved.view ?? {};
    const restored = [x, y, zoom].every(Number.isFinite) && !!zoom;
    anchor = { id: selected?.id ?? "", revision: model.revision };
    state = {
      screen,
      model,
      source,
      edit,
      selected: anchor.id,
      instance: 0,
      hovered: "",
      mode: "design",
      passing: false,
      view: restored ? saved.view! : { x: 0, y: 0, zoom: 1 },
      viewReady: restored,
      frameWidth: number(saved.frameWidth, 480),
      panels: restorePanels(),
    };
    return;
  }
  const selected = selectedIn(model);
  // Follow from here if the way from the original anchor is not known.
  if (!session.connects(anchor.revision, model.revision))
    anchor = { id: selected, revision: model.revision };
  const same = model.revision === state.model.revision;
  setState({
    screen,
    model,
    source,
    edit,
    staged: staging(edit, model),
    selected,
    hovered: same ? state.hovered : "",
  });
}

export const select = (selected: string, instance = 0) => {
  picks++;
  anchor = { id: selected, revision: state.model.revision };
  if (selected !== state.selected || instance !== state.instance)
    setState({ selected, instance, editing: undefined });
};
export const hover = (hovered: string) => {
  if (hovered !== state.hovered) setState({ hovered });
};
export const setMode = (mode: Mode) => {
  if (mode !== state.mode)
    setState({ mode, hovered: "", editing: undefined, passing: false });
};
export const setPanel = (slot: PanelSlot, patch: Partial<PanelState>) =>
  setState({
    panels: { ...state.panels, [slot]: { ...state.panels[slot], ...patch } },
  });
export const notify = (text: string, tone: "error" | "info" = "info") =>
  setState({ notice: { tone, text } });

/** What to select afterwards. The selection follows its element otherwise. */
type Follow = "new" | "parent" | undefined;
type RunOptions = {
  /** The version the IDs belong to. */
  at?: string;
  follow?: Follow;
  summary?: string;
};

/** Wait for an edit and keep the selection. The edit server explains a refusal in `state.edit`. */
async function finish(
  saving: Promise<EditResult>,
  before: { layers: Layer[]; at: string },
  follow?: Follow,
) {
  const started = picks;
  const { selected } = state;
  const { notice } = state;
  if (notice?.tone === "error") setState({ notice: undefined });
  try {
    const { revision, nodes } = await saving;
    if (started !== picks || !follow) return true;
    const after = session.modelOf(revision);
    if (follow === "parent")
      anchor = {
        id: parentOf(before.layers, selected)?.id ?? "",
        revision: before.at,
      };
    else if (after)
      anchor = { id: newLayer(before.layers, after.layers, nodes), revision };
    setState({ selected: selectedIn(state.model), instance: 0 });
    return true;
  } catch {
    return false;
  }
}

// Edits run one at a time. Each may use the IDs of the version it was made for.
function run(command: EditCommand | EditCommand[], options: RunOptions = {}) {
  const { at = state.model.revision, follow, summary } = options;
  const { layers } = session.modelOf(at) ?? state.model;
  if (refused()) return Promise.resolve(false);
  return finish(
    session.apply(command, { at, summary }),
    { layers, at },
    follow,
  );
}

export const undo = () =>
  canUndo(state) && !refused() ? finish(session.undo(), here()) : undefined;
export const redo = () =>
  canRedo(state) && !refused() ? finish(session.redo(), here()) : undefined;
/** Undo or redo one entry of the history with everything it changed. */
export function travel(entry: HistoryEntry) {
  const here = entry.documents.some((d) => d.document === session.document);
  if (here && refused()) return;
  const { layers, revision } = state.model;
  const going = entry.undone ? session.redo(entry) : session.undo(entry);
  return finish(going, { layers, at: revision });
}
const here = () => ({ layers: state.model.layers, at: state.model.revision });
export const dismiss = () => {
  session.dismiss();
  setState({ notice: undefined });
};

const command = (id: string, name: string, value: Value | undefined) =>
  value === undefined
    ? ({ type: "unset", id, name } as const)
    : ({ type: "set", id, name, value } as const);

/**
 * Write properties of one element as a single undo step. An undefined value
 * returns the property to its default.
 */
export function setProps(
  id: string,
  values: Record<string, Value | undefined>,
  at = state.model.revision,
) {
  const { layers } = session.modelOf(at) ?? state.model;
  const layer = layers.find((l) => l.id === id);
  const pending =
    at === state.model.revision ? pendingValues(state.edit.overlay, id) : {};
  const commands = Object.entries(values).flatMap(([name, value]) => {
    const field = layer?.fields.find((f) => f.name === name);
    const before = name in pending ? pending[name] : field?.value;
    return field && !field.locked && before !== value
      ? [command(id, name, value)]
      : [];
  });
  clearPreview();
  return commands.length ? run(commands, { at }) : Promise.resolve(true);
}

let returning: Promise<void> | undefined;
/** Ends when the canvas no longer shows a drag that was cancelled, or undefined if it does not. */
export const cancelling = () => returning;
function abandon(gesture: { cancel(): Promise<void> }) {
  const mine = gesture.cancel().then(async () => {
    const shown = () => state.model.revision === state.edit.savedRevision;
    // The screen may never get there, for example if it throws now.
    for (let i = 0; i < 50 && !shown(); i++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    if (returning === mine) returning = undefined;
  });
  returning = mine;
}

export type PropsDrag = {
  /** Show these values, which replace the earlier ones of this drag. */
  update(values: Record<string, Value>): void;
  commit(): Promise<boolean>;
  cancel(): void;
};
/** A drag that nobody may do now. */
const still = { update() {}, commit: async () => false, cancel() {} };
/** Change properties of one element many times and save once. */
export function dragProps(id: string, summary?: string): PropsDrag {
  if (refused()) return still;
  const before = here();
  const gesture = session.gesture({ at: before.at, summary });
  return {
    update: (values) =>
      gesture.update(
        Object.entries(values).map(([name, value]) => command(id, name, value)),
      ),
    commit: () => finish(gesture.commit(), before),
    cancel: () => abandon(gesture),
  };
}

/** Try places among the siblings of a layer and save the last one. */
export function dragMove(id: string) {
  if (refused()) return still;
  const before = here();
  const gesture = session.gesture({ at: before.at });
  return {
    update: (to: string) => gesture.update({ type: "move", id, to }),
    commit: () => finish(gesture.commit(), before),
    cancel: () => abandon(gesture),
  };
}
/** What a layer of an earlier version is called on the canvas. */
export function current(id: string, revision: string) {
  if (revision === state.model.revision) return id;
  if (session.connects(revision, state.model.revision))
    return session.resolve(id, revision, state.model.revision) ?? "";
  // See `selectedIn`. Whoever is dragged is selected.
  return state.selected;
}
/** The way back from the canvas to an earlier version. */
export const original = (id: string, revision: string) =>
  session.resolve(id, state.model.revision, revision) ?? id;

/** Move a layer to the position of a sibling. */
export function move(id: string, to: string) {
  if (id !== to) return run({ type: "move", id, to });
}
/** Move a layer into a container. `index` counts its JSX elements. */
export const reparent = (
  id: string,
  parent: string,
  index?: number,
  at?: string,
) => run({ type: "reparent", id, parent, index }, { at });

/** Add a palette item to a container and select it. */
export const insert = (parent: string, name: string, index?: number) =>
  run({ type: "insert", id: parent, name, index }, { follow: "new" });

/** Whether an element can be removed or moved without changing other code. */
export const isLoose = (layer: Layer | undefined) => layer?.index !== undefined;

export function restructure(type: "remove" | "duplicate", id: string) {
  if (!isLoose(layerById(state, id))) {
    notify(
      "Code decides where this layer appears. Change it in the source instead.",
    );
    return;
  }
  return run(
    { type, id },
    {
      follow: type === "remove" ? "parent" : "new",
    },
  );
}
/** Put a new container around a layer. */
export const wrapIn = (id: string, name: string) =>
  run({ type: "wrap", id, name }, { follow: "new" });
export const labelOfItem = (name: string) => paletteItem(name)?.label ?? name;
/** Render the version on the canvas once more, for example after a click made it throw. */
export const retry = () => setState({ screen: { ...state.screen } });

type Recent = { files: string[] };
export const recentFiles = () => load<Recent>("recent").files ?? [];
/** Open another TSX file of the workspace. The dev server reloads every Studio page then. */
export async function openScreen(path: string) {
  const response = await fetch("/__nox/screens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path }),
  });
  if (!response.ok) throw new Error(await response.text());
  const { current }: { current: string } = await response.json();
  const before = [state.model.file, ...recentFiles()];
  const files = [...new Set([current, ...before])];
  save("recent", { files: files.slice(0, 8) });
  return current;
}
