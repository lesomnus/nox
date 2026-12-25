import { useSyncExternalStore } from "react";
import {
  type Scalar,
  type Value as CatalogValue,
  nameAttribute,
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
  Session,
  Task,
} from "../client";
import { knownVersion, type ScreenVersion } from "../client/version";
import type { PanelSlot } from "../panels/registry";
import {
  areSiblings,
  copyCommands,
  moveCommands,
  wrapCommands,
  type Place,
} from "./arrange";
import { ownItem } from "./app";
import { sourceName } from "./html";
import {
  layerBelow,
  partName,
  partOf,
  responsiveFields,
  rulesOf,
  splitName,
  withPart,
} from "./parts";
import { speakerOf } from "./speaker";
import { load, save } from "./persist";
import {
  allow,
  missingConsent,
  openModel,
  potentialModel,
  withScope,
  type Consent,
} from "./shared";
import {
  childrenOf,
  followLayer,
  indexOf,
  newLayers,
  outermost,
  parentOf,
  pathTo,
  stageMove,
  type StagedMove,
} from "./tree";

export type Mode = "design" | "preview";
export type View = { x: number; y: number; zoom: number };
export type Rect = { x: number; y: number; width: number; height: number };
export type Value = Scalar;
/** What a property can be set to. */
type AnyValue = CatalogValue | undefined;
/** A line that something being dragged lines up with, or a distance worth telling. */
export type Guide = {
  /** The direction in which positions are compared. The line of an `x` guide is vertical. */
  axis: "x" | "y";
  at: number;
  start: number;
  end: number;
  label?: string;
};
export type Drag =
  /** A size, spacing or position drag of the selection. An empty label hides the pointer badge. */
  | {
      kind: "value";
      label: string;
      part?: string;
      guides?: Guide[];
      /** Areas elsewhere that have the same size now. */
      equal?: Rect[];
    }
  /** Selecting everything in a rectangle. */
  | { kind: "marquee"; rect: Rect }
  /** `parent` is set when the element would leave its container. */
  | {
      kind: "move";
      name: string;
      parent?: string;
      /** The version `parent` belongs to. The canvas moves on during the drag. */
      at: string;
      copy?: boolean;
    }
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
  /** The layers and the text of the version on the canvas, which can be a draft. */
  model: Model;
  source: string;
  /** What the edit server knows about the file. It can be a step ahead of the canvas. */
  edit: EditState;
  /** The layer selected last. Empty when nothing is selected. */
  selected: string;
  /** Every selected layer, with `selected` at the end. None is inside another one. */
  selection: readonly string[];
  /** Which rendered copy was picked when one element renders several times. */
  instance: number;
  hovered: string;
  mode: Mode;
  /** Clicks reach the app while designing, for as long as Alt is held. */
  passing: boolean;
  view: View;
  /** Set once the canvas has fitted or restored its view. */
  viewReady: boolean;
  /** The width of the frame that is being edited. */
  frameWidth: number;
  /** The widths of all frames. Each shows the same screen. */
  frames: readonly number[];
  /** Which frame is being edited. */
  frame: number;
  /** Edits of responsive properties go to the rule for elements below this width. */
  below?: number;
  rulers: boolean;
  /** Only the canvas is shown. */
  bare: boolean;
  panels: Record<PanelSlot, PanelState>;
  /** The assistant gets its own column next to the properties, where there is room. */
  split: boolean;
  dialog?: "help" | "insert" | "open" | "actions" | "shared";
  /** What somebody has to agree to, because an edit of this layer changes more than one element. */
  asking?: { layer: string; consent: readonly Consent[]; place: boolean };
  /** Where the insert dialog adds a component, unless it follows the selection. */
  insertAt?: Place;
  /** The menu for the selection, at this point of the page. */
  menu?: { x: number; y: number };
  /** Layer whose text is being edited on the canvas, and the property with the text. */
  editing?: string;
  editingField?: string;
  drag?: Drag;
  /** A sibling move that the canvas does not show yet. */
  staged?: StagedMove;
  notice?: { tone: "error" | "info"; text: string };
  /** Dialogs, drawers and menus that are shown open while designing. The source says nothing of it. */
  opened: { ids: readonly string[]; revision: string };
  /** Where the app wanted to go. The canvas stays. */
  away?: { url: string; newTab: boolean };
};

let state: StudioState;
const listeners = new Set<() => void>();
export const getState = () => state;
export function setState(patch: Partial<StudioState>) {
  const before = state;
  state = { ...state, ...patch };
  if (patch.frameWidth && !patch.frames) {
    const width = patch.frameWidth;
    state.frames = state.frames.map((w, i) => (i === state.frame ? width : w));
  }
  if (
    patch.view ||
    patch.frameWidth ||
    patch.rulers !== undefined ||
    patch.panels ||
    patch.split !== undefined ||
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
  layersOf(s)[indexOf(layersOf(s), id)];
export const nameField = (layer: Layer) =>
  layer.fields.find((f) => f.name === nameAttribute);
/** What people call a layer: its own name, or else its component. */
export const nameOfLayer = (layer: Layer) =>
  String(nameField(layer)?.value || layer.name);
export const activeLayer = (s: StudioState) => layerById(s, s.selected);
export const isBusy = (s: StudioState) =>
  s.edit.busy || s.edit.overlay.length > 0;
export const canUndo = (s: StudioState) => s.edit.canUndo || s.edit.busy;
export const canRedo = (s: StudioState) => s.edit.canRedo;
/** The path of the screen in the workspace without its directories. */
export const nameOf = (file: string) => file.split("/").at(-1)!;

/** Values of a layer that are being changed and that `model` does not have yet. */
export function pendingValues(overlay: readonly NodeCommand[], id: string) {
  const values: Record<string, Value | undefined> = {};
  for (const command of overlay)
    if (command.id !== id) continue;
    else if ("path" in command && command.path) {
      const name = partName(command.name, ...command.path);
      if (command.type === "unset") values[name] = undefined;
      else if (command.type === "set" && typeof command.value !== "object")
        values[name] = command.value;
    } else if (command.type === "set" && typeof command.value !== "object")
      values[command.name] = command.value;
    else if (command.type === "unset") values[command.name] = undefined;
  return values;
}
/** A layer with the values that are still being saved. */
export function withPending(
  layer: Layer,
  overlay: readonly NodeCommand[] = state.edit.overlay,
): Layer {
  const values = pendingValues(overlay, layer.id);
  if (!Object.keys(values).length) return layer;
  const fields = layer.fields.map((f) =>
    sourceName(layer, f.name) in values
      ? ({
          ...f,
          value: values[sourceName(layer, f.name)],
          parts: undefined,
        } as typeof f)
      : f,
  );
  for (const [given, value] of Object.entries(values)) {
    const { name, path } = splitName(given);
    const index = path.length ? fields.findIndex((f) => f.name === name) : -1;
    if (index >= 0)
      fields[index] = {
        ...fields[index],
        parts: withPart(fields[index].parts, path, value),
      };
  }
  return { ...layer, fields };
}

type SavedScreen = {
  view: View;
  frameWidth: number;
  frames: number[];
  frame: number;
  selected: string;
  name: string;
};
function persist(before: StudioState) {
  if (state.panels !== before.panels) save("panels", state.panels);
  if (state.split !== before.split) save("dock", { split: state.split });
  if (state.rulers !== before.rulers) save("canvas", { rulers: state.rulers });
  const { view, viewReady, frameWidth, frames, frame, selected } = state;
  save("screen:" + state.model.file, {
    view: viewReady ? view : undefined,
    frameWidth,
    frames,
    frame,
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
    open: !!(saved[slot]?.open ?? open),
    tab: String(saved[slot]?.tab ?? tab),
  });
  return {
    left: panel("left", 248, true, "layers"),
    right: panel("right", 300, true, "design"),
    bottom: panel("bottom", 220, false, "code"),
    aside: panel("aside", 340, false, "assistant"),
  };
}

/** Somebody else who has the open file, so that this page can only look. */
export type Holder = {
  kind: Session["kind"];
  label: string;
  task?: Task;
  /** This page handed the file over, so it may take it back. */
  mine: boolean;
};
const holders = new WeakMap<EditState, Holder | null>();
function findHolder({ lease, pendingTask: task }: EditState): Holder | null {
  const { client } = session;
  if (task && task.actor !== client.session)
    return {
      kind: task.by.kind,
      label: speakerOf(task.by.label),
      task,
      mine: task.approver === client.session,
    };
  if (!lease || lease.mine) return null;
  const owner = client.state?.sessions[lease.owner];
  return {
    kind: owner?.kind ?? "human",
    label: speakerOf(owner?.label ?? "Somebody"),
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
function denied() {
  const holder = holderOf(state);
  if (!holder) return false;
  const who = holder.label;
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
let anchor: { ids: readonly string[]; revision: string } = {
  ids: [],
  revision: "",
};
const selecting = (selection: readonly string[]) => ({
  selection,
  selected: selection.at(-1) ?? "",
});

/** The model without what the consent to edit shared layers makes possible. */
let plain: Model;
/** What a version allows now. */
const modelAt = (revision: string) => {
  const model = session.modelOf(revision);
  return model && openModel(model);
};
/** The layers as they would be if every shared one could be edited, to say what is possible. */
export const potentialLayers = () => potentialModel(plain).layers;
let answer: ((yes: boolean) => void) | undefined;
/** Answers `consentTo`. */
export function settleConsent(yes: boolean) {
  const { asking } = state;
  if (yes && asking) allow(asking.consent);
  setState({
    dialog: undefined,
    asking: undefined,
    model: openModel(plain),
    staged: staging(state.edit, openModel(plain)),
  });
  answer?.(yes);
  answer = undefined;
}
/**
 * Asks once in a session before an edit changes every row of a list or every use of a component.
 * `place` is for moving, copying or deleting. Undefined if there is nothing to ask.
 */
export function consentTo(ids: readonly string[], place = false) {
  const missing = ids.flatMap((id) => {
    const layer = layerById(state, id);
    const consent = missingConsent(layer, place);
    return layer && consent.length ? [{ layer: layer.id, consent, place }] : [];
  });
  if (!missing.length) return;
  answer?.(false);
  const consent = [...new Set(missing.flatMap((m) => m.consent))];
  setState({ dialog: "shared", asking: { ...missing[0], consent } });
  return new Promise<boolean>((resolve) => (answer = resolve));
}
/** Does something to layers, after asking if they are shared. */
export async function consented(
  ids: readonly string[],
  place: boolean,
  act: () => unknown,
): Promise<boolean> {
  if (denied()) return false;
  // Without a question the edit starts at once, so that keys pressed in a row stay in order.
  const asked = consentTo(ids, place);
  if (asked && !(await asked)) return false;
  return (await act()) !== false;
}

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

// When a refusal appeared, and for which version of the file.
let refused: { since: number; revision: string } | undefined;
/** A refusal explains one version of the file. Drop it once a later one is saved. */
function forgetRefusal({ conflict, error, savedRevision, busy }: EditState) {
  if (!conflict && !error) return (refused = undefined);
  const now = Date.now();
  refused ??= { since: now, revision: savedRevision };
  if (refused.revision === savedRevision || busy) return;
  // The change that caused a conflict can be announced after it.
  if (now - refused.since > 1000) session.dismiss();
  else refused.revision = savedRevision;
}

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
    setState({
      edit: next,
      staged: staging(next, state.model),
      ...settled(next),
    });
    if (state.editing && isLocked(state)) setState({ editing: undefined });
    forgetRefusal(next);
  });
  let epoch = client.state?.epoch;
  client.listen((message) => {
    if (!state) return;
    if (client.state && client.state.epoch !== epoch) {
      if (epoch)
        notify("The edit server restarted. The undo history was lost.");
      epoch = client.state.epoch;
    }
    if (message.type !== "event") return;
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

/** What the selected layers are called in the version on the canvas. */
function selectionIn(model: Model): readonly string[] {
  const { ids, revision } = anchor;
  if (revision === model.revision) return ids;
  const known = (ids: readonly string[], from: string) =>
    ids.flatMap((id) => session.resolve(id, from, model.revision) ?? []);
  if (session.connects(revision, model.revision)) return known(ids, revision);
  const before = state.model.revision;
  if (session.connects(before, model.revision))
    return known(state.selection, before);
  // The canvas can be faster than the answer to an edit. A drag only reorders.
  const { staged } = state;
  if (staged && model.layers.length === staged.next.length)
    return state.selection.flatMap(
      (id) => model.layers[indexOf(staged.next, id)]?.id ?? [],
    );
  return state.selection.flatMap(
    (id) => followLayer(state.model.layers, model.layers, id) || [],
  );
}
/** Correct a selection that was guessed because the canvas was faster than the edit server. */
function settled({ busy }: EditState) {
  const { revision } = state.model;
  if (anchor.revision === revision) return;
  if (session.connects(anchor.revision, revision)) {
    const next = selectionIn(state.model);
    return next.join() === state.selection.join() ? undefined : selecting(next);
  }
  if (!busy) anchor = { ids: state.selection, revision };
}

/** Show a version of the screen that is about to be, or already is, on the canvas. */
export function showScreen({ model: shown, source }: ScreenVersion) {
  plain = shown;
  const model = openModel(shown);
  const edit = session.getState();
  if (!state) {
    const saved = load<SavedScreen>("screen:" + model.file);
    const selected = model.layers.find(
      (l) => l.id === saved.selected && l.name === saved.name,
    );
    const { x, y, zoom } = saved.view ?? {};
    const restored = [x, y, zoom].every(Number.isFinite) && !!zoom;
    anchor = { ids: selected ? [selected.id] : [], revision: model.revision };
    const frameWidth = number(saved.frameWidth, 480);
    const frame = Math.max(0, number(saved.frame, 0));
    const frames = (saved.frames ?? []).filter(Number.isFinite);
    const several = frames[frame] === frameWidth;
    state = {
      model,
      source,
      edit,
      ...selecting(anchor.ids),
      instance: 0,
      hovered: "",
      mode: "design",
      passing: false,
      view: restored ? saved.view! : { x: 0, y: 0, zoom: 1 },
      viewReady: restored,
      frameWidth,
      frames: several ? frames : [frameWidth],
      frame: several ? frame : 0,
      rulers: load<{ rulers: boolean }>("canvas").rulers ?? true,
      bare: false,
      panels: restorePanels(),
      split: load<{ split: boolean }>("dock").split === true,
      opened: { ids: [], revision: model.revision },
    };
    return;
  }
  const selection = selectionIn(model);
  // Follow from here if the way from the original anchor is not known, and will not be.
  if (!session.connects(anchor.revision, model.revision) && !edit.busy)
    anchor = { ids: selection, revision: model.revision };
  const same = model.revision === state.model.revision;
  setState({
    model,
    source,
    edit,
    staged: staging(edit, model),
    ...selecting(selection),
    hovered: same ? state.hovered : "",
    ...(!same && {
      opened: {
        ids: state.opened.ids.flatMap(
          (id) =>
            nameIn(id, state.opened.revision, model.revision, model) || [],
        ),
        revision: model.revision,
      },
    }),
  });
}

/**
 * A field saves what was typed when it loses the focus. That has to happen before the selection
 * or the mode changes, because the field goes away with them.
 */
function settleInput() {
  const { activeElement: input } = document;
  if (input instanceof HTMLElement && input.dataset.idle === "false")
    input.blur();
}
export const select = (selected: string, instance = 0) =>
  selectAll(selected ? [selected] : [], instance);
/** Select several layers. What is inside another one of them is left out. */
export function selectAll(ids: readonly string[], instance = 0) {
  settleInput();
  const last = ids.at(-1);
  const outer = outermost(layersOf(state), ids);
  const selection =
    last && outer.includes(last)
      ? [...outer.filter((id) => id !== last), last]
      : outer;
  picks++;
  anchor = { ids: selection, revision: state.model.revision };
  if (
    selection.join() !== state.selection.join() ||
    instance !== state.instance
  )
    setState({
      ...selecting(selection),
      instance,
      editing: undefined,
      below: undefined,
    });
}
/** Add a layer to the selection or take it out. It replaces layers around and inside it. */
export function toggleSelected(id: string, instance = 0) {
  const { selection } = state;
  if (selection.includes(id))
    return selectAll(selection.filter((other) => other !== id));
  const layers = layersOf(state);
  const above = pathTo(layers, id).map((l) => l.id);
  selectAll(
    [...selection.filter((other) => !above.includes(other)), id],
    instance,
  );
}
export const isSelected = (id: string) => state.selection.includes(id);
/** Work in another frame. The same element stays selected. */
export function setFrame(frame: number) {
  if (frame !== state.frame && state.frames[frame])
    setState({
      below: undefined,
      frame,
      frames: state.frames,
      frameWidth: state.frames[frame],
    });
}
/** Show the screen at several widths. The frame closest to the current width stays active. */
export function setFrames(frames: readonly number[], frame?: number) {
  const { frameWidth } = state;
  const nearest = frames.reduce(
    (best, width, i) =>
      Math.abs(width - frameWidth) < Math.abs(frames[best] - frameWidth)
        ? i
        : best,
    0,
  );
  const next = frame ?? nearest;
  setState({ below: undefined, frames, frame: next, frameWidth: frames[next] });
}
export const hover = (hovered: string) => {
  if (hovered !== state.hovered) setState({ hovered });
};
export const setMode = (mode: Mode) => {
  if (mode === state.mode) return;
  settleInput();
  setState({ mode, hovered: "", editing: undefined, passing: false });
};
export const setPanel = (slot: PanelSlot, patch: Partial<PanelState>) =>
  setState({
    panels: { ...state.panels, [slot]: { ...state.panels[slot], ...patch } },
  });
/** Choose a component to insert here, or next to the selection. */
export function openInsert(insertAt?: Place) {
  if (!denied()) setState({ dialog: "insert", insertAt });
}
export const notify = (text: string, tone: "error" | "info" = "info") =>
  setState({ notice: { tone, text } });

/** Layers of the version before the edit to select afterwards, or what the edit added. */
type Follow = "new" | readonly string[] | undefined;
export type RunOptions = {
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
  const { notice } = state;
  if (notice?.tone === "error") setState({ notice: undefined });
  try {
    const { revision, nodes } = await saving;
    if (started !== picks || !follow) return true;
    const after = modelAt(revision);
    if (follow !== "new") anchor = { ids: follow, revision: before.at };
    else if (after)
      anchor = {
        ids: newLayers(before.layers, after.layers, nodes).filter(Boolean),
        revision,
      };
    setState({ ...selecting(selectionIn(state.model)), instance: 0 });
    return true;
  } catch {
    return false;
  }
}

// Edits run one at a time. Each may use the IDs of the version it was made for.
export function run(
  command: EditCommand | EditCommand[],
  options: RunOptions = {},
) {
  const { at = state.model.revision, follow, summary } = options;
  const { layers } = modelAt(at) ?? state.model;
  if (denied()) return Promise.resolve(false);
  const scoped = Array.isArray(command)
    ? command.map((c) => withScope(c, layers))
    : withScope(command, layers);
  return finish(session.apply(scoped, { at, summary }), { layers, at }, follow);
}

// Edits that are still being saved can be undone as well. The session waits for them.
export const undo = () =>
  canUndo(state) && !denied() ? finish(session.undo(), here()) : undefined;
/** Do what the edit server refused because somebody else changed the same layers since. */
export function undoAnyway() {
  const { anyway } = state.edit.error ?? {};
  const entry = session.client.state?.history.entries.find(
    (e) => e.id === anyway?.entry,
  );
  if (!anyway || !entry || denied()) return;
  return finish(session[anyway.op](entry, true), here());
}
export const redo = () =>
  (canRedo(state) || state.edit.busy) && !denied()
    ? finish(session.redo(), here())
    : undefined;
/** Undo or redo one entry of the history with everything it changed. */
export function travel(entry: HistoryEntry) {
  const shown = entry.documents.some((d) => d.document === session.document);
  if (shown && denied()) return;
  const going = entry.undone ? session.redo(entry) : session.undo(entry);
  return finish(going, here());
}
const here = () => ({ layers: state.model.layers, at: state.model.revision });
export const dismiss = () => {
  session.dismiss();
  setState({ notice: undefined });
};

function command(id: string, given: string, value: AnyValue): NodeCommand {
  const { name, path } = splitName(given);
  const at = path.length ? { path } : {};
  return value === undefined
    ? { type: "unset", id, name, ...at }
    : { type: "set", id, name, value, ...at };
}
/**
 * The commands that set properties of a layer. While editing for narrow elements, responsive ones
 * go to the rule for them, which is made or removed as needed.
 */
export function propCommands(
  id: string,
  values: Record<string, AnyValue>,
  layer = layerById(state, id),
): NodeCommand[] {
  const { below } = state;
  const field = layer?.fields.find((f) => f.kind === "breakpoints");
  const known = field && !field.locked ? responsiveFields(field) : {};
  const all = Object.entries(values);
  const own = all.filter(
    ([name]) => below !== undefined && Object.hasOwn(known, name),
  );
  const rest = all
    .filter((entry) => !own.includes(entry))
    .map(([name, value]) => command(id, sourceName(layer, name), value));
  if (!own.length || !field) return rest;
  const { name } = field;
  const rule = rulesOf(layer).find((r) => r.width === below);
  const wanted = own.filter(([, value]) => value !== undefined);
  if (!rule)
    return wanted.length
      ? [
          ...rest,
          {
            type: "list",
            id,
            name,
            op: "insert",
            value: {
              width: below!,
              ...Object.fromEntries(wanted),
            } as CatalogValue,
          },
        ]
      : rest;
  const left = (rule.part.parts ?? []).filter(
    (p) =>
      p.name !== "width" &&
      !own.some(([n, value]) => n === p.name && value === undefined),
  );
  // A rule that changes nothing goes away.
  if (!left.length && !wanted.length)
    return [
      ...rest,
      { type: "list", id, name, op: "remove", index: rule.index },
    ];
  return [
    ...rest,
    ...own.flatMap(([prop, value]) =>
      value === undefined && !rule.part.parts?.some((p) => p.name === prop)
        ? []
        : [command(id, partName(name, rule.index, prop), value)],
    ),
  ];
}
/** A layer as the inspector edits it now, which can be the one of a rule. */
export const layerNow = (layer: Layer, below = state.below) =>
  below === undefined ? layer : layerBelow(layer, below);

/**
 * Properties of several layers are edited through one layer that stands for all of them. Its ID
 * lists theirs, and everything that sets properties accepts it.
 */
export const groupId = (ids: readonly string[]) => ids.join(",");
export const idsOf = (id: string) => id.split(",");

/**
 * Write properties of one element, or of a group, as a single undo step. An undefined value
 * returns the property to its default.
 */
export const setProps = (
  id: string,
  values: Record<string, AnyValue>,
  at = state.model.revision,
) =>
  setEach(
    idsOf(id).map((id) => [id, values]),
    at,
  );
/** Write different values to several elements as a single undo step. */
export function setEach(
  entries: readonly (readonly [id: string, values: Record<string, AnyValue>])[],
  at = state.model.revision,
) {
  const { layers } = modelAt(at) ?? state.model;
  const commands = entries.flatMap(([id, values]) => {
    const layer = layers.find((l) => l.id === id);
    const pending =
      at === state.model.revision ? pendingValues(state.edit.overlay, id) : {};
    const shown = layer && layerNow(layer);
    const changed = Object.entries(values).filter(([name, value]) => {
      const field = partOf(shown, name);
      const given = sourceName(layer, name);
      const before = given in pending ? pending[given] : field?.value;
      return field && !field.locked && (before !== value || field.parts);
    });
    return changed.length
      ? propCommands(id, Object.fromEntries(changed), layer)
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
  /** Whether there was anything to show yet. */
  started(): boolean;
};
/** Change properties of one element or a group many times and save once. */
export function dragProps(id: string, summary?: string): PropsDrag {
  const drag = dragEdit(summary);
  return {
    ...drag,
    update: (values) =>
      drag.update(idsOf(id).flatMap((id) => propCommands(id, values))),
  };
}

/** A drag that nobody may do now. */
const still = {
  update() {},
  commit: async () => false,
  cancel() {},
  started: () => false,
};
/** Try arrangements in the running app and save the last one. IDs are those from the start. */
export function dragEdit(summary?: string) {
  if (denied()) return still;
  const before = here();
  let gesture: ReturnType<EditSession["gesture"]> | undefined;
  return {
    update(commands: NodeCommand[]) {
      gesture ??= session.gesture({ at: before.at, summary });
      gesture.update(commands.map((c) => withScope(c, before.layers)));
    },
    commit: () =>
      gesture ? finish(gesture.commit(), before) : Promise.resolve(true),
    cancel() {
      if (gesture) abandon(gesture);
    },
    started: () => !!gesture,
  };
}
/** What a layer of an earlier version is called on the canvas. */
export function current(id: string, revision: string) {
  if (revision === state.model.revision) return id;
  if (session.connects(revision, state.model.revision))
    return session.resolve(id, revision, state.model.revision) ?? "";
  // See `selectionIn`. Whoever is dragged is selected.
  const index = anchor.revision === revision ? anchor.ids.indexOf(id) : -1;
  return state.selection[index] ?? "";
}
/** What a layer of one version is called in another one, which a frame can show already. */
export function nameIn(id: string, from: string, to: string, next?: Model) {
  if (from === to) return id;
  if (to === state.model.revision) return current(id, from);
  if (session.connects(from, to)) return session.resolve(id, from, to) ?? "";
  const layers = (revision: string) =>
    revision === next?.revision
      ? next.layers
      : (session.modelOf(revision) ?? knownVersion(revision)?.model)?.layers;
  const [before, after] = [layers(from), layers(to)];
  return before && after ? followLayer(before, after, id) : "";
}
/** Show a dialog, drawer or menu open while designing, or stop that. */
export function toggleOpened(id: string) {
  const { ids, revision } = state.opened;
  setState({
    opened: {
      ids: ids.includes(id) ? ids.filter((o) => o !== id) : [...ids, id],
      revision,
    },
  });
}
/** Move a layer to the position of a sibling. */
export function move(id: string, to: string) {
  if (id !== to) return run({ type: "move", id, to });
}
const summaryOf = (what: string, { length }: readonly string[]) =>
  length > 1 ? `${what} ${length} layers` : `${what} a layer`;
/** Move layers into a container. */
export function moveInto(ids: readonly string[], place: Place) {
  const commands = moveCommands(state.model.layers, ids, place);
  if (commands.length)
    return run(commands, { summary: summaryOf("Move", ids) });
}
/** Copy layers of this screen to a container and select the copies. */
export const copyInto = (ids: readonly string[], place: Place) =>
  run(copyCommands(state.model.layers, ids, place), {
    follow: outermost(state.model.layers, ids),
    summary: summaryOf("Copy", ids),
  });

/** Add a palette item to a container and select it. */
export const insert = (parent: string, name: string, index?: number) =>
  run({ type: "insert", id: parent, name, index }, { follow: "new" });

/** Whether an element can be removed or moved without changing other code. */
export const isLoose = (layer: Layer | undefined) => layer?.index !== undefined;
/** Whether it can be deleted, which also works for one of the two branches of a condition. */
export const isRemovable = (layer: Layer | undefined) =>
  isLoose(layer) || !!layer?.removable;

/** Why a layer cannot be moved, copied or deleted. */
export function whyFixed(layer: Layer | undefined) {
  const { by, reason } = layer?.placement ?? {};
  if (by === "root")
    return `This is ${reason![0].toLowerCase()}${reason!.slice(1)}, so it stays where it is.`;
  return `Code decides where this layer appears${reason ? `: ${reason[0].toLowerCase()}${reason.slice(1)}` : ""}. Change it in the source instead.`;
}
/**
 * Whether these layers can be moved and copied, or something else that `can` tells. If not, it
 * tells why, or asks when a consent is all that is missing.
 */
export function areLoose(ids: readonly string[], can = isLoose) {
  const fixed = ids.find((id) => !can(layerById(state, id)));
  if (ids.length && fixed === undefined) return true;
  const open = potentialLayers();
  if (ids.length && ids.every((id) => can(open.find((l) => l.id === id))))
    void consentTo(ids, true);
  else notify(whyFixed(layerById(state, fixed ?? "")));
  return false;
}
/** Give a layer a name. Without one it is called like its component. */
export function nameLayer(id: string, name: string) {
  const layer = layerById(state, id);
  const next = name.trim().replace(/\s+/g, " ");
  if (!layer || next === (nameField(layer)?.value ?? "")) return;
  const own = next && next !== layer.name ? next : undefined;
  if (own === undefined && nameField(layer)?.value === undefined) return;
  return run(command(id, nameAttribute, own), {
    summary: own ? `Name a layer ${own.slice(0, 60)}` : "Remove a layer name",
  });
}
/** What an action on layers starts with: the outermost ones, and the consent to change them. */
function onOutermost(
  given: readonly string[],
  place: boolean,
  act: (ids: string[], layers: Layer[]) => unknown,
) {
  const ids = outermost(state.model.layers, given);
  const open = potentialLayers();
  const fixed = ids.find((id) => {
    const layer = open[indexOf(open, id)];
    return place && !isLoose(layer) && !isRemovable(layer);
  });
  // Nobody has to agree to something that does not work anyway.
  if (fixed !== undefined)
    return void notify(whyFixed(layerById(state, fixed)));
  return consented(ids, place, () => act(ids, state.model.layers));
}
/** Remove layers and select what contained the first one. */
export const removeLayers = (given: readonly string[]) =>
  onOutermost(given, true, (ids, layers) => {
    if (!areLoose(ids, isRemovable)) return;
    const parent = parentOf(layers, ids[0])?.id;
    return run(
      ids.map((id) => ({ type: "remove", id })),
      {
        follow: parent ? [parent] : [],
        summary: summaryOf("Remove", ids),
      },
    );
  });
/** Copy layers next to themselves and select the copies. */
export const duplicateLayers = (given: readonly string[]) =>
  onOutermost(given, true, (ids, layers) => {
    if (!areLoose(ids)) return;
    const places = ids.map((id) => layerById(state, id)!.index!);
    const parent = parentOf(layers, ids[0])?.id;
    if (ids.length > 1 && parent && areSiblings(layers, ids))
      return copyInto(ids, { parent, index: Math.max(...places) + 1 });
    return run(
      ids.map((id) => ({ type: "duplicate", id })),
      { follow: "new", summary: summaryOf("Duplicate", ids) },
    );
  });
/** Put a new container around layers of one parent. */
export const wrapLayers = (given: readonly string[], name: string) =>
  onOutermost(given, false, (ids, layers) => {
    const commands = wrapCommands(layers, ids, name);
    if (commands)
      return run(commands, {
        follow: "new",
        summary: `Wrap in ${labelOfItem(name)}`,
      });
  });
/** Remove a container and leave its children in its place. */
export const unwrapLayer = (id: string) =>
  onOutermost([id], false, (_, layers) =>
    run(
      { type: "unwrap", id },
      {
        follow: childrenOf(layers, id).map((l) => l.id),
        summary: `Unwrap ${layerById(state, id)?.name ?? "a layer"}`,
      },
    ),
  );
/** Turn containers into another kind. Properties that both have stay. */
export const retagLayers = (given: readonly string[], name: string) =>
  onOutermost(given, false, (ids) =>
    run(
      ids.map((id) => ({ type: "retag", id, name })),
      { summary: `Change to ${name}` },
    ),
  );
export const labelOfItem = (name: string) => {
  const own = ownItem(name);
  const preset = own?.presets?.findIndex((p) => p.id === name) ?? -1;
  return (
    own?.presetLabels[preset] ?? own?.label ?? paletteItem(name)?.label ?? name
  );
};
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
