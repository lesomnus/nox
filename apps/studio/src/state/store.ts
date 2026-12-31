import type { Blocked } from "./blocked";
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
import { copyNear, dom, nodeOf } from "../canvas/dom";
import { leaveCode } from "../canvas/frames";
import { clearPreview, draw, drawLive } from "../canvas/preview";
import { cancelGesture, gestureActive } from "../canvas/gesture";
import { isValue } from "../client/session";
import { isAmendable } from "../client/state";
import type {
  EditResult,
  EditSession,
  EditOptions,
  EditState,
  HistoryEntry,
  NodeCommand,
  Session,
  Task,
  AnyCommand,
  CodeCommand,
} from "../client";
import { matchLayers, type Matches } from "../client/match";
import { knownVersion, type ScreenVersion } from "../client/version";
import type { PanelSlot } from "../panels/registry";
import {
  areSiblings,
  copyCommands,
  moveCommands,
  withSpaces,
  wrapCommands,
  type Place,
} from "./arrange";
import { ownItem, usesNox } from "./app";
import { itemize, summarize } from "./summary";
import { isRun, keepEdges } from "./runs";
import {
  changeClasses,
  classChanges,
  splitClassList,
  type ClassChange,
} from "../source/classes";
import {
  clash,
  fromSource,
  isUtility,
  liftUtilities,
  sourceName,
  toSource,
  utilitiesFor,
} from "./html";
import {
  layerBelow,
  partName,
  partOf,
  responsiveFields,
  rulesOf,
  splitName,
  withPart,
} from "./parts";
import { wholeValues } from "./shorthand";
import { ownStates, renamesFor, twinsOf } from "./wiring";
import { speakerOf } from "./speaker";
import { load, save } from "./persist";
import { textTaken } from "./guard";
import { tellOpen } from "./circle";
import { isAddressHere } from "../client/place";
import { componentNamed, viewOf, type Focus } from "./component";
import { closable, isExpanded, type Alone } from "../frame/protocol";
import {
  allow,
  forgetConsent,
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
  siblingsOf,
  stageMove,
  type StagedMove,
} from "./tree";

export type Mode = "design" | "preview";
export type Theme = "light" | "dark";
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
  /** A size, spacing or position drag of the selection. `setHint` tells what it comes to. */
  | { kind: "value"; part?: string }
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
      /** Where it goes, counted without the layers in `skip`. */
      place?: { parent: string; position: number; skip: readonly string[] };
      /** The canvas shows the arrangement at once and not with the next version. */
      instant?: boolean;
      /** The container it goes next to instead of inside. */
      beside?: {
        id: string;
        text: string;
        /** Holding still leads inside, and counts since then. */
        since?: number;
      };
    }
  /** Drawing a container. `parent` takes it, at the line. */
  | {
      kind: "draw";
      name: string;
      rect: Rect;
      parent?: string;
      line?: Rect;
      reason?: string;
    }
  /** `reason` tells why the container under the pointer refuses the element. */
  | {
      kind: "insert";
      name: string;
      parent?: string;
      line?: Rect;
      reason?: string;
    };
/** A container that is drawn on the canvas. */
export type Tool = "Stack" | "Box";
/** Text that is typed on the canvas. It outlives every version of the file until it is saved. */
export type TextEdit = {
  /** Another number is another editor. */
  key: number;
  /** The layer in the version on the canvas. Empty if it is gone. */
  id: string;
  field: string;
  instance: number;
  /** Which of the places that show the text it is on, if there are several. */
  nth?: number;
  /** The text in the file when the edit started. */
  value: string;
  /** The step in the history that added the layer. The first text is a part of it. */
  added?: string;
  /** What to start with, if that is not the text in the file. */
  draft?: string;
  /**
   * Why it cannot be saved. Somebody changed the text to `now`, the layer is gone, the edit was
   * refused, or it `waits` for somebody else who has the file.
   */
  lost?: "changed" | "gone" | "refused" | "waits";
  now?: string;
};
export type PanelState = { size: number; open: boolean; tab: string };
/** What was open before a component, to go back there. */
export type Stop = {
  file: string;
  component?: string;
  opening?: Opening;
  /** The layer that was selected in a version of the file. */
  selected: string;
  revision: string;
};
/** How a component came to be open by itself. See `Alone`. */
export type Opening = Pick<Alone, "key" | "sample" | "from" | "place"> & {
  /** What else the page shows that is a view of its own, by the names that the page has for it. */
  beside?: readonly string[];
};
/** What of a file is open by itself, and the way there. */
export type InFile = Pick<StudioState, "component" | "opening" | "trail">;
/** A step that a message offers. */
export type Way = { label: string; run: () => unknown };
export type StudioState = Focus & {
  /** The layers and the text of the version on the canvas, which can be a draft. */
  model: Model;
  source: string;
  /** The places that lead to the open component, the first one first. */
  trail: readonly Stop[];
  opening?: Opening;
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
  /** The width that shows the rules of a query, and the one from before somebody asked for it. */
  visit?: { query: string; width: number; back: number };
  /**
   * The class whose rule takes the new values of the selection, or none for the element itself.
   * Only for the selection with this `pick`.
   */
  newValues?: { pick: number; to?: string };
  /** The widths of all frames. Each shows the same screen. */
  frames: readonly number[];
  /** Which frame is being edited. */
  frame: number;
  /** Edits of responsive properties go to the rule for elements below this width. */
  below?: number;
  rulers: boolean;
  /** The theme of the screen, if somebody chose one. See `themeForPage` for the usual one. */
  screenTheme?: Theme;
  /** Only the canvas is shown. */
  bare: boolean;
  panels: Record<PanelSlot, PanelState>;
  /** The assistant gets its own column next to the properties, where there is room. */
  split: boolean;
  dialog?:
    | "help"
    | "insert"
    | "open"
    | "new"
    | "setup"
    | "component"
    | "property"
    | "actions"
    | "shared"
    | "sheet"
    | "states";
  /** What somebody has to agree to, because an edit of this layer changes more than one element. */
  asking?: {
    layer: string;
    consent: readonly Consent[];
    place: boolean;
    remove: boolean;
  };
  /** What somebody has to agree to, because an edit of this rule changes more than one element. */
  rule?: { title: string; text: string; yes: string };
  /** Where the insert dialog adds a component, unless it follows the selection. */
  insertAt?: Place;
  /** The layer whose name is being typed in Layers. The canvas gets the focus back if it had it. */
  renaming?: { id: string; canvas?: boolean };
  /** The menu for the selection, at this point of the page. */
  menu?: { x: number; y: number };
  /** The text that is being edited on the canvas. */
  editing?: TextEdit;
  /** What the next drag on the canvas draws. */
  tool?: Tool;
  /** Counts the selections that somebody made. A layer that only gets another ID is no news. */
  pick: number;
  drag?: Drag;
  /** A sibling move that the canvas does not show yet. */
  staged?: StagedMove;
  /** What the canvas can pass to each screen, by path. Typed in Studio, and in no file of the app. */
  previewStates: Readonly<Record<string, readonly PreviewState[]>>;
  /** The name of the one that is shown. Empty: only what the setup gives. Default: the first. */
  shownState?: string;
  /** Where in the app the screen is, if somebody said so. A preview state can have another one. */
  address?: string;
  /** Pages are shown with what the app has around them, if its setup tells. */
  shell: boolean;
  /** What the frame says about both. */
  place?: { path: string; route?: string };
  hasShell?: boolean;
  /** Which properties the screen got when it threw, if it is known. */
  given?: readonly string[];
  /** The one of every frame, while they show several. */
  frameStates?: readonly string[];
  notice?: {
    tone: "error" | "info";
    text: string;
    /** It tells that somebody else has the file, so it goes away when they are done. */
    held?: boolean;
    /** Says what went wrong, if it is not an edit. */
    title?: string;
    /** What can be done about it. */
    way?: Way;
  };
  /** Dialogs, drawers and menus that are shown open while designing. The source says nothing of it. */
  opened: {
    ids: readonly string[];
    revision: string;
    /** Those that are open only while something is dragged into them. */
    lent: readonly string[];
    /** Those that were just inserted, which are open as long as the selection is in them. */
    fresh?: readonly string[];
  };
  /**
   * Why undo or redo stopped. The next step is in another file, and somebody has to agree to that,
   * or it is `gone` because a file was saved outside Studio.
   */
  stuck?: {
    op: "undo" | "redo";
    entry: HistoryEntry;
    gone: boolean;
    /** What the open file has next, which waits for it. */
    waiting?: HistoryEntry;
  };
  /** The draft that the agent of the open conversation works on now, also after it finished one. */
  agentTask?: string;
  /** The person has stopped it, and it needs a moment. */
  agentStopping?: boolean;
  /** Choices that are saved once nobody else has the file, oldest first. */
  choices: readonly Choice[];
  /** Somebody else has the file for so long that this window is only for viewing. */
  heldLong: boolean;
  /** Everything that waits for the file, in the order that it was done. */
  waits: readonly Wait[];
  /** What an insert waits for. See `known.ts`. */
  settling?: string;
  /** Where the app wanted to go. The canvas stays. */
  away?: { url: string; newTab: boolean };
  /** What the network policy kept the screen from. See `blocked.ts`. */
  blocked: readonly Blocked[];
};

/** Commands for one version of the file. */
type Choice = { commands: EditCommand[]; at: string; options: RunOptions };

/** Something that a person did while somebody else has the file. */
export type Wait = {
  /** What an action does. A value and a choice wait at their field instead. */
  said?: string;
  /** The layers that it is about, in the version `at`. */
  ids?: readonly string[];
  at: string;
  /** It is long enough to be told. */
  told: boolean;
  /** For `choices`, which tell more about it. */
  choice: boolean;
  /** Whether it still makes sense. */
  wanted(): boolean;
  /** Hands it to the session, because another screen opens. */
  leave(): void;
  cancel(): void;
};

/** What the app would pass to a screen in one situation. */
export type PreviewState = {
  name: string;
  props: Readonly<Record<string, unknown>>;
  /** Where in the app it is, such as `/assets?as=Mina`. */
  address?: string;
};
/** Names what is on the canvas: a screen by its path, or a component of a file. */
export const placeNow = (s: StudioState) =>
  s.component ? `${s.model.file}#${s.component}` : s.model.file;
/** Whether a component is open by itself. One that has no name is all that its file shows. */
export const isInside = (s: Pick<InFile, "component" | "trail">) =>
  s.component !== undefined || s.trail.length > 0;
/** What a frame passes to the screen. */
export function shownPreview(
  s: StudioState,
  frame = s.frame,
): PreviewState | undefined {
  const states = s.previewStates[placeNow(s)] ?? [];
  const name = s.frameStates?.[frame] ?? s.shownState;
  return name === ""
    ? undefined
    : (states.find((state) => state.name === name) ?? states[0]);
}

let state: StudioState;
const listeners = new Set<() => void>();
export const getState = () => state;
/** Counts what a person does, which tells a message about it from one about something earlier. */
let acts = 0;
let noticed = 0;
if (typeof document !== "undefined")
  for (const act of ["keydown", "pointerdown"])
    document.addEventListener(act, () => void acts++, true);
export function setState(patch: Partial<StudioState>) {
  const before = state;
  if (patch.notice) noticed = acts;
  state = { ...state, ...patch };
  if (patch.selection && state.opened.fresh?.length)
    state.opened = withoutLeft(state);
  if (patch.frameWidth && !patch.frames) {
    const width = patch.frameWidth;
    // Several states are easier to compare at one width.
    state.frames = state.frames.map((w, i) =>
      state.frameStates || i === state.frame ? width : w,
    );
  }
  if (
    patch.view ||
    patch.frameWidth ||
    "shownState" in patch ||
    "address" in patch ||
    patch.shell !== undefined ||
    "frameStates" in patch ||
    patch.rulers !== undefined ||
    "screenTheme" in patch ||
    patch.panels ||
    patch.split !== undefined ||
    patch.selected !== undefined
  )
    persist(before);
  for (const notify of listeners) notify();
}
/** What stays open now that something else is selected. */
function withoutLeft({ opened, selection, model }: StudioState) {
  const fresh = opened.fresh ?? [];
  const around = new Set(
    selection.flatMap((id) => pathTo(model.layers, id).map((l) => l.id)),
  );
  const left = around.size ? fresh.filter((id) => !around.has(id)) : [];
  return left.length
    ? {
        ...opened,
        ids: opened.ids.filter((id) => !left.includes(id)),
        fresh: fresh.filter((id) => !left.includes(id)),
      }
    : opened;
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
/** Whether undo does something, which can also be to offer a step in another file. */
export const canUndo = ({ edit }: StudioState) =>
  edit.canUndo || edit.busy || edit.elsewhere.undo;
export const canRedo = ({ edit }: StudioState) =>
  edit.canRedo || edit.elsewhere.redo;
/** The path of the screen in the workspace without its directories. */
export const nameOf = (file: string) => file.split("/").at(-1)!;

const classList = (layer: Layer | undefined) =>
  String(layer?.fields.find((f) => f.name === "className")?.value ?? "");
/** Values of a layer that are being changed and that `model` does not have yet. */
export function pendingValues(
  overlay: readonly NodeCommand[],
  id: string,
  /** The class list in `model`, which a command only has some classes of. */
  classes = "",
) {
  const values: Record<string, Value | undefined> = {};
  for (const command of overlay)
    if (command.id !== id) continue;
    else if (command.type === "class") {
      const now = "className" in values ? values.className : classes;
      const list = changeClasses(splitClassList(String(now ?? "")), command);
      values.className = list.join(" ") || undefined;
    } else if ("path" in command && command.path) {
      const name = partName(command.name, ...command.path);
      if (command.type === "unset") values[name] = undefined;
      else if (command.type === "set" && typeof command.value !== "object")
        values[name] = command.value;
    } else if (command.type === "set" && typeof command.value !== "object")
      values[command.name] = command.value;
    else if (command.type === "unset") values[command.name] = undefined;
  return values;
}
let chosen: { from: readonly Choice[]; model: Model; made: NodeCommand[] };
/** The choices that wait for somebody else, for the version on the canvas. */
function chosenNow({ choices, model }: StudioState) {
  if (chosen?.from !== choices || chosen.model !== model)
    chosen = {
      from: choices,
      model,
      made: choices.flatMap(({ commands, at }) =>
        (commands as NodeCommand[]).flatMap((command) => {
          if (!setsValues(command)) return [];
          const id = nameIn(command.id, at, model.revision, model);
          return id ? [{ ...command, id }] : [];
        }),
      ),
    };
  return chosen.made;
}
let merged: { overlay: unknown; waiting: unknown; all: NodeCommand[] };
/**
 * What `model` does not have yet: edits on their way, and choices that wait for somebody else. The
 * canvas can show an edit already of which the model comes a moment later.
 */
export function unsaved(s: StudioState): readonly NodeCommand[] {
  const overlay = session.ahead(s.model.revision);
  const waiting = chosenNow(s);
  if (!waiting.length) return overlay;
  if (merged?.overlay !== overlay || merged.waiting !== waiting)
    merged = { overlay, waiting, all: [...overlay, ...waiting] };
  return merged.all;
}
/** Whether a property of a layer, or of one in a group, waits for somebody else. */
export const isWaiting = (s: StudioState, id: string, name: string) =>
  s.choices.length > 0 && chosenNow(s).some((c) => isAbout(c, id, name));
const isAbout = (c: NodeCommand, id: string, name: string) =>
  idsOf(id).includes(c.id) &&
  (c.type === "class" ? "className" : "name" in c && c.name) ===
    nameInSource(layerById(state, c.id), splitName(name).name);
/** Takes back what waits for a property, so that the field shows what the file has. */
export function cancelChoice(id: string, name: string) {
  const { model } = state;
  const isIt = (command: EditCommand, at: string) => {
    if (!setsValues(command)) return false;
    const [c] = flat(command);
    const now = nameIn(c.id, at, model.revision, model);
    return !!now && isAbout({ ...c, id: now }, id, name);
  };
  const choices = state.choices.flatMap((choice) => {
    const commands = choice.commands.filter((c) => !isIt(c, choice.at));
    return commands.length ? [{ ...choice, commands }] : [];
  });
  setState({ choices });
  if (!choices.length) for (const w of state.waits) if (w.choice) w.cancel();
}
/** How many changes of this window are not in the file yet, because somebody else has it. */
export function waitingCount(s: StudioState = state) {
  const chosen = new Set(
    s.choices.flatMap(({ commands }) =>
      flat(commands).map((c) => `${c.id} ${"name" in c ? c.name : c.type}`),
    ),
  );
  const others = s.waits.filter((w) => !w.choice && w.wanted());
  return chosen.size + others.length;
}
/** How many of them belong to a screen that is not open any more. */
export const leftBehind = () => behind.size;
/** The attribute that a command for a property is about. */
const nameInSource = (layer: Layer | undefined, name: string) =>
  isUtility(layer, name) ? "className" : sourceName(layer, name);

/** A layer with the values that are still being saved. */
export function withPending(
  layer: Layer,
  overlay: readonly NodeCommand[] = unsaved(state),
): Layer {
  const values = pendingValues(overlay, layer.id, classList(layer));
  if (!Object.keys(values).length) return layer;
  const fields = layer.fields.map((f) =>
    sourceName(layer, f.name) in values
      ? ({
          ...f,
          value: fromSource(layer, f.name, values[sourceName(layer, f.name)]),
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
  const next = { ...layer, fields };
  return "className" in values ? liftUtilities(next) : next;
}

type SavedScreen = {
  view: View;
  frameWidth: number;
  frames: number[];
  frame: number;
  shownState: string;
  address: string;
  frameStates: string[];
  selected: string;
  name: string;
};
function persist(before: StudioState) {
  if (state.panels !== before.panels) save("panels", state.panels);
  if (state.split !== before.split) save("dock", { split: state.split });
  const { rulers, screenTheme, shell } = state;
  if (
    rulers !== before.rulers ||
    screenTheme !== before.screenTheme ||
    shell !== before.shell
  )
    save("canvas", { rulers, screenTheme, shell });
  const { view, viewReady, frameWidth, frames, frame, selected } = state;
  const { shownState, address, frameStates } = state;
  save("screen:" + placeNow(state), {
    view: viewReady ? view : undefined,
    frameWidth,
    frames,
    frame,
    shownState,
    address,
    frameStates,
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
  /** The agent is done, and this page can go on with its draft by hand. */
  open?: boolean;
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
      open: isAmendable(task, client.session),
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
/**
 * Whether an agent works on the open file. That can take minutes, and somebody has to decide about
 * what it wrote, while an edit in another window is done soon.
 */
const isHeldByAgent = (s: StudioState) => {
  const holder = isLocked(s) ? holderOf(s) : undefined;
  return holder?.kind === "ai" && !!holder.task;
};
/** Whether this page may not change the open file now. */
export function isLocked(s: StudioState) {
  const holder = holderOf(s);
  return !!holder && !isReviewing(s);
}
/**
 * Whether only values can be changed. Without the server nobody can tell what becomes of the
 * layers, so everything about their order and number waits for it, while a value is kept.
 */
export const isStill = (s: StudioState) => isLocked(s) || !s.edit.connected;
/** Whether edits go into the finished draft of an agent instead of the file. */
export function isReviewing(s: StudioState) {
  const { open, task } = holderOf(s) ?? {};
  return !!open && task!.id !== s.agentTask;
}
/** Who keeps this page from editing, and why. */
export function lockedBy(s: StudioState): string | undefined {
  const holder = holderOf(s);
  if (!holder || isReviewing(s)) return;
  const { label, task, mine } = holder;
  if (task?.unattended)
    return `The window that asked for this work of ${label} is closed. Take it over or discard it to edit.`;
  if (task?.state === "submitted" && task.id !== s.agentTask)
    return !mine
      ? `A draft of ${label} waits for the window that asked for it.`
      : task.execution === "denied"
        ? `The canvas does not show the draft of ${label}, because you did not run its code. Run it or discard the draft to edit.`
        : `${label} wrote new code. Decide whether to run it, then you can edit.`;
  return mine
    ? `${label} is working on this file. You can edit when it is done, or stop it.`
    : `${label} is editing this file. You can edit when that is done.`;
}
const OFFLINE =
  "Studio is disconnected, so nothing was changed. Only values that you type in Properties are kept until it is back.";
/** Refuses what cannot wait for the connection, and says so. */
export function deniedOffline() {
  if (state.edit.connected) return false;
  setState({ notice: { tone: "info", text: OFFLINE, held: true } });
  return true;
}
/** Tells why nothing happened, instead of trying an edit that has to fail. */
function denied(values = false) {
  if (!values && deniedOffline()) return true;
  const text = lockedBy(state);
  if (!text) return false;
  setState({ notice: { tone: "info", text, held: true } });
  return true;
}

/** Whether an edit made now would be saved, at once or in a moment. Says why not. */
export const mayEdit = () => comesFree() || comesBack() || !denied();
/** How long a connection may be lost before anybody hears of it. */
export const BLIP_MS = 600;
/** When the connection was lost. */
let lost: number | undefined;
function followConnection() {
  if (!state) return;
  lost = state.edit.connected ? undefined : (lost ?? Date.now());
}
listeners.add(followConnection);
/** Whether Studio only just lost the connection, which is mostly back at once. */
export const comesBack = () =>
  !state.edit.connected && Date.now() - (lost ?? Date.now()) < BLIP_MS;
/** What was done before anybody could know of a lost connection waits for so long. */
const BACK_MS = 10_000;
/**
 * Ends when Studio is connected again, or when that takes too long. The status bar names the action
 * meanwhile. Returns whether it is still wanted.
 */
const back = (said: string, ids: readonly string[]) =>
  new Promise<boolean>((resolve) => {
    const end = (wanted: boolean) => {
      stop();
      clearTimeout(late);
      clearTimeout(tell);
      setState({ waits: state.waits.filter((w) => w !== own) });
      resolve(wanted);
    };
    let own: Wait = {
      ...{ said, ids, choice: false, told: false },
      at: state.model.revision,
      wanted: () => true,
      leave: () => end(false),
      cancel: () => end(false),
    };
    setState({ waits: [...state.waits, own] });
    const stop = subscribe(() => state.edit.connected && end(true));
    const late = setTimeout(end, BACK_MS, true);
    const tell = setTimeout(() => {
      const told = { ...own, told: true };
      const waits = state.waits.map((w) => (w === own ? told : w));
      own = told;
      setState({ waits });
    }, BLIP_MS);
  });
/** Whether another window has the file for a moment. Nobody knows that without the server. */
const comesFree = () =>
  isLocked(state) && !state.heldLong && state.edit.connected;
/**
 * Does something to layers once another window is done, or once a lost connection is back. What was
 * done before this window became view only waits for as long as it takes. `act` gets their IDs of
 * then, and `said` names it. Undefined if there is nothing to wait for.
 */
function onceFree(
  ids: readonly string[],
  said: string,
  act: (ids: string[]) => unknown,
): Promise<boolean> | undefined {
  if (leaving || !(comesFree() || comesBack())) return;
  const removes = said.startsWith(REMOVE);
  const { revision: at } = state.model;
  const screen = session;
  const go = async () => {
    const now = ids.flatMap((id) => nameIn(id, at, state.model.revision) || []);
    if (ids.length && !now.length) {
      // Whoever wanted to remove it has nothing left to do, but did not do it either.
      if (removes)
        notify("The layer was gone already, so nothing was removed.");
      else session.refuseAction(said, GONE);
      return false;
    }
    return (await act(now)) !== false;
  };
  // `act` looks again, and says why nothing happens if the connection is still lost.
  if (comesBack())
    return back(said, ids).then(
      (wanted) => wanted && session === screen && go(),
    );
  return whenFree(go, undefined, { said, ids });
}
const REMOVE = "Remove";
const GONE = "The layer is gone, because the file was changed meanwhile.";

const QUICK_MS = 300;
/** What was handed to the session of a screen that is not open any more, and is not saved yet. */
const behind = new Set<Promise<unknown>>();
/** An edit of the screen that is about to be left. It waits by itself, whatever is open then. */
let leaving: (() => Promise<void>) | undefined;
/**
 * Does something that a person did as soon as nobody else has the file, however long that takes.
 * `wanted` tells whether it still makes sense then. An action has a name, `said`, and the status
 * bar shows it with a way to cancel it.
 */
export async function whenFree(
  act: () => Promise<boolean>,
  wanted: () => boolean = () => true,
  {
    said,
    ids,
    choice = false,
  }: { said?: string; ids?: readonly string[]; choice?: boolean } = {},
): Promise<boolean> {
  const screen = session;
  for (;;) {
    const reason = lockedBy(state);
    if (reason) {
      const what = choice ? "Your change" : "What you typed";
      const text = `${reason} ${what} is saved then.`;
      /** Set if another screen is opened meanwhile. */
      let left: Promise<boolean> | undefined;
      let cancelled = false;
      let wake = () => {};
      let own: Wait;
      const drop = () => {
        const waits = state.waits.filter((w) => w !== own);
        if (waits.length !== state.waits.length) setState({ waits });
      };
      own = {
        ...{ said, ids, choice, wanted, told: false },
        at: state.model.revision,
        leave() {
          left = wanted() ? act() : Promise.resolve(false);
          const saving = left.catch(() => {});
          behind.add(saving);
          void saving.then(() => behind.delete(saving));
          drop();
          wake();
        },
        cancel() {
          cancelled = true;
          drop();
          wake();
        },
      };
      setState({ waits: [...state.waits, own] });
      // The quick edit of another window is not worth a word.
      const tell = setTimeout(() => {
        if (!said)
          return setState({ notice: { tone: "info", text, held: true } });
        const told = { ...own, told: true };
        const waits = state.waits.map((w) => (w === own ? told : w));
        own = told;
        setState({ waits });
      }, QUICK_MS);
      while (!left && !cancelled) {
        await new Promise<void>((resolve) => {
          const look = () => {
            if (!isLocked(state)) wake();
          };
          const stop = subscribe(look);
          wake = () => {
            stop();
            resolve();
          };
          if (left || cancelled) wake();
          else look();
        });
        // The canvas can still show a draft, whose layers may not be those of the file.
        const shown = () =>
          isReviewing(state) ||
          state.model.revision === state.edit.savedRevision;
        for (
          let i = 0;
          i < 100 && !left && !cancelled && !shown() && !isLocked(state);
          i++
        )
          await new Promise((resolve) => setTimeout(resolve, 20));
        // Somebody can have it again already.
        if (!isLocked(state)) break;
      }
      clearTimeout(tell);
      drop();
      if (left) return left;
      if (cancelled) {
        if (state.notice?.held && !state.waits.length)
          setState({ notice: undefined });
        return false;
      }
      if (!wanted()) return false;
      // `leaveWaiting` leaves nothing behind, so this is for what came after it.
      if (session !== screen) return false;
    }
    const mark = session.refusalMark;
    if (await act()) return true;
    // Somebody took the file at the same moment, or else the edit itself was refused.
    if (session !== screen || !isLocked(state)) return false;
    session.takeRefusals(mark);
  }
}
/**
 * Hands everything that waits for the file to its session, which saves it once nobody else has
 * the file. Call it before another screen takes the place of this one. `text` does the same with
 * a text on the canvas. Returns whether somebody else has the file.
 */
export function leaveWaiting(text?: () => unknown) {
  const screen = session;
  const seen = state;
  const isHeld = () => isLocked({ ...seen, edit: screen.getState() });
  leaving = async () => {
    if (!isHeld()) return;
    await new Promise<void>((resolve) => {
      const stop = screen.subscribe(() => {
        if (isHeld()) return;
        stop();
        resolve();
      });
    });
  };
  try {
    text?.();
    for (const wait of [...state.waits]) wait.leave();
  } finally {
    leaving = undefined;
  }
  return isHeld();
}

/** Somebody who has the file for longer than this is not done in a moment. */
const LONG_MS = 4000;
let long: ReturnType<typeof setTimeout> | undefined;
/** Finds out who will not be done in a moment. What waits already is kept. */
function followHolder() {
  if (!state) return;
  const held = isLocked(state);
  if (!held || isHeldByAgent(state)) {
    clearTimeout(long);
    long = undefined;
    if (state.heldLong !== held) setState({ heldLong: held });
  } else
    long ??= setTimeout(() => {
      if (isLocked(state)) setState({ heldLong: true });
    }, LONG_MS);
}
listeners.add(followHolder);

/**
 * The commands of a choice for a later version. Whoever has the file goes on meanwhile, and each
 * position of a drag is a version. Undefined if that one has something else where they are about.
 */
function asOf({ commands, at }: Choice, to: string) {
  if (at === to) return commands;
  const [then, now] = [modelAt(at), modelAt(to)];
  const moved = flat(commands).flatMap((c) => {
    if (c.type !== "set" && c.type !== "unset") return [];
    const id = nameIn(c.id, at, to);
    const valueIn = (model: Model | undefined, id: string) => {
      const layer = model?.layers.find((l) => l.id === id);
      const field = layer?.fields.find(
        (f) => nameInSource(layer, f.name) === c.name,
      );
      return layer && JSON.stringify([layer.name, field]);
    };
    const before = valueIn(then, c.id);
    return id && before && before === valueIn(now, id) ? [{ ...c, id }] : [];
  });
  return moved.length === flat(commands).length ? moved : undefined;
}
/** Runs commands once nobody else has the file. Several that wait are one step. */
function choose(next: Choice): Promise<boolean> {
  const { choices } = state;
  const last = choices.at(-1);
  const before =
    last && !last.options.extend && !next.options.extend
      ? asOf(last, next.at)
      : undefined;
  setState({
    choices: before
      ? [
          ...choices.slice(0, -1),
          {
            at: next.at,
            commands: [...before, ...next.commands],
            // The history finds words for all of them.
            options: {},
          },
        ]
      : [...choices, next],
  });
  return (choosing ??= saveChoices().finally(() => (choosing = undefined)));
}
let choosing: Promise<boolean> | undefined;
async function saveChoices() {
  const act = async () => {
    const { choices } = state;
    setState({ choices: [] });
    const saving = choices.map(async ({ commands, at, options }) => {
      const all = flat(commands);
      const why = all.map((c) => (leaving ? undefined : isGone(c, at)));
      // The others are still possible.
      for (const reason of new Set(why))
        if (reason)
          session.refuse(
            all.filter((_, i) => why[i] === reason),
            at,
            reason,
          );
      const rest = all.filter((_, i) => !why[i]);
      if (rest.length === all.length)
        return runNow(commands, { ...options, at });
      if (rest.length) await runNow(rest, { ...options, at });
      return false;
    });
    return (await Promise.all(saving)).every(Boolean);
  };
  const saved = await whenFree(act, () => state.choices.length > 0, {
    choice: true,
  });
  // After a refusal the inspector shows what the file has.
  if (state.choices.length) setState({ choices: [] });
  return saved;
}
/** Why a choice makes no sense any more, if what it is about is gone since the version `at`. */
function isGone(command: NodeCommand, at: string): string | undefined {
  const id = nameIn(command.id, at, state.model.revision);
  if (!id) return GONE;
  if (!("name" in command)) return;
  const has = (layer: Layer | undefined) =>
    layer?.fields.some((f) => nameInSource(layer, f.name) === command.name);
  const before = modelAt(at)?.layers.find((l) => l.id === command.id);
  const now = layerById(state, id);
  if (before && now && has(before) && !has(now))
    return `${nameOfLayer(now)} does not have this property any more.`;
}
/** Like `run`, but the field shows that the change waits if somebody else has the file. */
export function runChoice(
  command: EditCommand | EditCommand[],
  options: RunOptions = {},
) {
  const { at = state.model.revision } = options;
  if (!isLocked(state) || leaving) return run(command, options);
  if (!state.heldLong)
    return choose({ commands: [command].flat(), at, options });
  // The menu was opened before this window became view only. A message that goes away would not be enough.
  session.refuse(flat(command), at, lockedBy(state)!);
  return Promise.resolve(false);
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

/** The model of the whole file, without what the consent to edit shared layers makes possible. */
let plain: Model;
/** Every layer and component of the file, also those that are locked in another component. */
export const wholeModel = () => plain;
tellOpen(() => {
  const { component, shows } = state;
  return { model: plain, component, shows };
});
/** What can be changed in a version of the file now. */
const viewed = (model: Model, focus: Focus = state ?? {}) =>
  viewOf(openModel(model), focus);
const modelAt = (revision: string) => {
  const model = session.modelOf(revision);
  return model && viewed(model);
};
/** The layers as they would be if every shared one could be edited, to say what is possible. */
export const potentialLayers = () =>
  viewOf(potentialModel(plain), state).layers;
let answer: ((yes: boolean) => void) | undefined;
/** Answers `consentTo`. */
export function settleConsent(yes: boolean) {
  const { asking } = state;
  if (yes && asking) allow(asking.consent);
  setState({
    dialog: undefined,
    asking: undefined,
    model: viewed(plain),
    staged: staging(state.edit, viewed(plain)),
  });
  answer?.(yes);
  answer = undefined;
}
/**
 * Asks once in a session before an edit changes every row of a list or every use of a component.
 * `place` is for moving, copying or deleting. Undefined if there is nothing to ask.
 */
export function consentTo(
  ids: readonly string[],
  place = false,
  remove = false,
) {
  const missing = ids.flatMap((id) => {
    const layer = layerById(state, id);
    const consent = missingConsent(layer, place, remove);
    return layer && consent.length
      ? [{ layer: layer.id, consent, place, remove }]
      : [];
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
  /** Names it, as in the history. */
  said: string,
  act: (ids: readonly string[]) => unknown,
  remove = false,
): Promise<boolean> {
  const later = onceFree(ids, said, (ids) =>
    consented(ids, place, said, act, remove),
  );
  if (later) return later;
  if (denied()) return false;
  // Without a question the edit starts at once, so that keys pressed in a row stay in order.
  const asked = consentTo(ids, place, remove);
  if (asked && !(await asked)) return false;
  return (await act(ids)) !== false;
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

// When something else than an edit was refused, and for which version of the file.
let refused: { since: number; revision: string; heard: boolean } | undefined;
/**
 * That undo did not work explains one version of the file. Drop it once a later one is saved. What
 * an edit did not do is still to be done then.
 */
function forgetRefusal({ savedRevision, busy }: EditState) {
  if (!session.isPassing) return (refused = undefined);
  const now = Date.now();
  // The change that caused a conflict can be announced after it.
  const heard = session.knowsWhy;
  refused ??= { since: now, revision: savedRevision, heard };
  if (!refused.heard)
    Object.assign(refused, { revision: savedRevision, heard });
  if (refused.revision === savedRevision || busy) return;
  if (now - refused.since > 1000) session.dismiss();
  else refused.revision = savedRevision;
}

const waitsFor = (task: Task, session: string) =>
  task.state === "submitted" && task.approver === session;
let disconnect = () => {};
/**
 * Follow the edits of one file. Call it before the first `showScreen`, and before `replaceScreen`
 * with the session of the next screen.
 */
export function connect(edit: EditSession) {
  disconnect();
  session = edit;
  edit.describe = (commands, layers = []) =>
    summarize(commands, layers, labelOfItem);
  edit.clash = clash;
  edit.seen = (revision) => knownVersion(revision)?.model;
  edit.itemize = (commands, layers = []) => itemize(commands, layers);
  const { client } = edit;
  let told = edit.refusalMark;
  const unsubscribe = edit.subscribe(() => {
    if (!state) return;
    const { conflict, error } = edit.getState();
    const mark = told;
    told = edit.refusalMark;
    // The person holds the pointer, so tell them why the drag stops, not that a save failed.
    // An edit from before the drag is another matter.
    if (
      (edit.isPassing || (told > mark && edit.dragRefused)) &&
      gestureActive()
    ) {
      cancelGesture();
      edit.takeRefusals(mark);
      if (error) notify(error.message);
      else notify("The file changed during the drag, so it was cancelled.");
    }
    const next = edit.getState();
    const { stuck } = state;
    // Something else is next by now.
    const over =
      stuck &&
      (stuck.gone
        ? // What made it impossible can arrive after that was said.
          stuck.op === "undo"
          ? next.canUndo
          : next.canRedo
        : next.savedRevision !== state.edit.savedRevision ||
          !client.state?.history.entries.some(
            (e) => e.id === stuck.entry.id && e.undone === stuck.entry.undone,
          ));
    setState({
      ...(over && { stuck: undefined }),
      edit: next,
      staged: staging(next, state.model),
      ...settled(next),
    });
    if (state.notice?.held && !isStill(state)) setState({ notice: undefined });
    forgetRefusal(next);
  });
  let epoch = client.state?.epoch;
  let steps = client.state?.history.entries ?? [];
  const moves = new Map(client.state?.tasks.map((t) => [t.id, t.rebased]));
  const forget = client.listen((message) => {
    if (!state) return;
    if (client.state && client.state.epoch !== epoch) {
      const { entries } = client.state.history;
      const kept = new Set(entries.map((e) => e.id));
      const lost = steps.filter((e) => !kept.has(e.id)).length;
      if (epoch)
        notify(
          [
            "The edit server restarted.",
            client.state.tasks.some((t) => waitsFor(t, client.session)) &&
              "Your draft is still there.",
            steps.length &&
              (!lost
                ? "The undo history is still there."
                : `${lost === 1 ? "One step" : `${lost} steps`} in the history cannot be undone any more, because files changed meanwhile.`),
          ]
            .filter(Boolean)
            .join(" "),
        );
      epoch = client.state.epoch;
    }
    steps = client.state?.history.entries ?? [];
    if (message.type !== "event") return;
    if (message.event === "task.draft") {
      const { task: id, rebased } = message.data;
      const before = moves.get(id) ?? 0;
      moves.set(id, rebased);
      const task = client.state?.tasks.find((t) => t.id === id);
      if (rebased <= before || !task?.attached.includes(edit.document)) return;
      return notify(
        `${nameOf(state.model.file)} was saved outside Studio. ${task.approver === client.session ? "Your draft" : "The draft"} is on top of the new version now.`,
      );
    }
    if (message.event === "task.changed") {
      const { task } = message.data;
      const { approver, reason, attached, by, changes } = task;
      const files = [...attached, ...changes.map((c) => c.document)];
      if (!files.includes(edit.document)) return;
      if (task.state === "rolled_back" && task.execution === "approved")
        void leaveCode();
      if (reason === "discarded_elsewhere" && approver === client.session)
        notify(`Another window discarded the draft of ${speakerOf(by.label)}.`);
      return;
    }
    if (message.event !== "document.changed") return;
    const { document, origin } = message.data;
    if (document.id !== edit.document) return;
    if ("session" in origin && origin.session === client.session) return;
    // What is typed goes on in the new version. See `followText` and `EditSession.trace`.
    cancelGesture();
    // This page saved the result of an agent itself, which is no news.
    const own = client.state?.tasks.some(
      (t) =>
        "session" in origin &&
        t.actor === origin.session &&
        t.approver === client.session,
    );
    if (own) return;
    const file = nameOf(document.path);
    const who =
      "session" in origin && client.state?.sessions[origin.session]?.label;
    setState({
      notice: {
        tone: "info",
        text: who
          ? `${who} changed ${file}. Showing the latest version.`
          : `${file} changed on disk. Showing the latest version.`,
      },
    });
  });
  disconnect = () => {
    unsubscribe();
    forget();
  };
}

// What was selected in each version since the last selection made by hand. A draft can remove a
// selected layer, and whoever discards it wants to go on with that layer.
let selectedIn = { picks, ids: new Map<string, readonly string[]>() };
const VERSIONS = 50;
function rememberSelection() {
  if (selectedIn.picks !== picks) selectedIn = { picks, ids: new Map() };
  const { ids } = selectedIn;
  if (!state.selection.length) return;
  ids.delete(state.model.revision);
  ids.set(state.model.revision, state.selection);
  if (ids.size > VERSIONS) ids.delete(ids.keys().next().value!);
}
/**
 * What was selected in a version that an undo or a discard went back to. The canvas also shows an
 * older version while a newer one is on its way, and what is selected there must not get lost.
 */
const selectedBefore = (model: Model) => {
  if (selectedIn.picks !== picks) return;
  if (session.getState().revision !== model.revision) return;
  const ids = selectedIn.ids.get(model.revision);
  const known = ids?.filter((id) => indexOf(model.layers, id) >= 0);
  return known?.length ? known : undefined;
};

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
    (id) => follow(state.model.layers, model.layers, id) || [],
  );
}
let matched:
  | { before: readonly Layer[]; after: readonly Layer[]; found: Matches }
  | undefined;
/** The same layer in a version that somebody else wrote, as well as that can be told. */
function follow(before: readonly Layer[], after: readonly Layer[], id: string) {
  if (matched?.before !== before || matched.after !== after)
    matched = { before, after, found: matchLayers(before, after) };
  const { found } = matched;
  const match = found.get(id);
  if (match) return match.to;
  const near = followLayer(before, after, id);
  // One that is known to be another layer is not this one.
  return [...found.values()].some(({ to }) => to === near) ? "" : near;
}
/** Correct a selection that was guessed because the canvas was faster than the edit server. */
function settled({ busy }: EditState) {
  const { revision } = state.model;
  if (anchor.revision === revision) {
    // The canvas went back to it before anybody told that it is the current one again.
    const had = state.selection.length
      ? undefined
      : selectedBefore(state.model);
    if (!had) return;
    anchor = { ids: had, revision };
    return selecting(had);
  }
  if (session.connects(anchor.revision, revision)) {
    let next = selectionIn(state.model);
    // The canvas went back before the answer to an undo was here.
    const had = next.length ? undefined : selectedBefore(state.model);
    if (had) anchor = { ids: (next = had), revision };
    return next.join() === state.selection.join() ? undefined : selecting(next);
  }
  if (!busy) anchor = { ids: state.selection, revision };
}

/** What belongs to one screen, as somebody left it the last time. */
function stateOf(model: Model, source: string, component?: string) {
  const saved = load<SavedScreen>(
    "screen:" + model.file + (component ? `#${component}` : ""),
  );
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
  return {
    model,
    source,
    component,
    shows: undefined,
    edit: session.getState(),
    ...selecting(anchor.ids),
    instance: 0,
    hovered: "",
    shownState: saved.shownState,
    address: isAddressHere(saved.address ?? "") ? saved.address : undefined,
    place: undefined,
    given: undefined,
    frameStates:
      several && saved.frameStates?.length === frames.length
        ? saved.frameStates
        : undefined,
    passing: false,
    view: restored ? saved.view! : { x: 0, y: 0, zoom: 1 },
    viewReady: restored,
    frameWidth,
    frames: several ? frames : [frameWidth],
    frame: several ? frame : 0,
    opened: { ids: [], lent: [], revision: model.revision },
  } satisfies Partial<StudioState>;
}
const anywhere = new Set<StudioState["dialog"]>(["help", "open", "new"]);
let vanished = (_name: string, _file: string) => {};
/** Calls back when the open component is not in its file any more. */
export const onVanished = (heard: typeof vanished) => void (vanished = heard);
/**
 * Goes on with another screen. The window stays as it is, and everything about the screen before
 * goes away. Call it after `connect`, which has to have the session of the new one.
 */
export function replaceScreen(
  { model: shown, source }: ScreenVersion,
  { component, opening, trail = [] }: Partial<InFile> = {},
) {
  answer?.(false);
  answer = undefined;
  forgetConsent();
  // Whoever opened the component by itself knows that its uses change.
  if (component) allow(["definition"]);
  plain = shown;
  doomed = [];
  refused = undefined;
  picks++;
  // The same file goes on, with what is still on its way to it.
  const same = state.model.file === shown.file;
  const { choices, heldLong } = state;
  state = {
    ...state,
    ...stateOf(viewed(shown, { component }), source, component),
    trail,
    opening,
    pick: state.pick + 1,
    below: undefined,
    // Somebody can be faster than the screen, and these are not about the one before.
    dialog: anywhere.has(state.dialog) ? state.dialog : undefined,
    asking: undefined,
    insertAt: undefined,
    renaming: undefined,
    menu: undefined,
    editing: undefined,
    tool: undefined,
    drag: undefined,
    staged: undefined,
    notice: undefined,
    // It is about the last file.
    stuck: same ? state.stuck : undefined,
    choices: same ? choices : [],
    heldLong: same && heldLong,
    away: undefined,
    blocked: same ? state.blocked : [],
  };
  for (const notify of listeners) notify();
}

/** The setup of the app shows this export of the file, which only a frame knows. */
export function showsExport(shows: string | undefined) {
  if (shows === state.shows) return;
  const model = viewed(plain, { component: state.component, shows });
  const isThere = (id: string) => indexOf(model.layers, id) >= 0;
  setState({
    shows,
    model,
    staged: staging(state.edit, model),
    ...selecting(state.selection.filter(isThere)),
  });
}

/** Where the frame has the screen, which it finds out from the router and the setup of the app. */
export function showsPlace(place: StudioState["place"], hasShell = false) {
  if (
    place?.path !== state.place?.path ||
    place?.route !== state.place?.route ||
    hasShell !== !!state.hasShell
  )
    setState({ place, hasShell });
}

/** Show a version of the screen that is about to be, or already is, on the canvas. */
export function showScreen({ model: shown, source }: ScreenVersion) {
  plain = shown;
  const { component: open } = state ?? {};
  // Without any component, the file has an error for now.
  if (open && shown.components?.length && !componentNamed(shown, open))
    setTimeout(() => {
      if (state.component === open && !componentNamed(plain, open))
        vanished(open, plain.file);
    });
  const model = viewed(shown);
  const edit = session.getState();
  if (!state) {
    const canvas = load<{
      rulers: boolean;
      screenTheme: Theme;
      shell: boolean;
    }>("canvas");
    state = {
      ...stateOf(model, source),
      trail: [],
      pick: 0,
      choices: [],
      heldLong: false,
      waits: [],
      blocked: [],
      previewStates: {},
      mode: "design",
      rulers: canvas.rulers ?? true,
      shell: canvas.shell === true,
      screenTheme: (["light", "dark"] as const).find(
        (theme) => theme === canvas.screenTheme,
      ),
      bare: false,
      panels: restorePanels(),
      split: load<{ split: boolean }>("dock").split === true,
    };
    return;
  }
  rememberSelection();
  // What is inside of another component now cannot stay selected.
  const isThere = (id: string) => indexOf(model.layers, id) >= 0;
  const found = selectionIn(model).filter(isThere);
  const had = found.length ? undefined : selectedBefore(model);
  if (had) anchor = { ids: had, revision: model.revision };
  const selection = had ?? found;
  const openedIn = (ids: readonly string[]) =>
    ids.flatMap(
      (id) => nameIn(id, state.opened.revision, model.revision, model) || [],
    );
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
    ...(state.editing && { editing: followText(state.editing, model) }),
    ...(state.renaming && { renaming: followName(state.renaming, model) }),
    hovered: same ? state.hovered : "",
    ...(!same && {
      opened: {
        ids: openedIn(state.opened.ids),
        lent: openedIn(state.opened.lent),
        fresh: openedIn(state.opened.fresh ?? []),
        revision: model.revision,
      },
    }),
  });
}

/**
 * A field saves what was typed when it loses the focus. That has to happen before the selection
 * or the mode changes, because the field goes away with them.
 */
export function settleInput() {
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
      pick: state.pick + 1,
      editing: keptText(),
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
/** Selects a layer around, in or next to the selected one, in the same item of a list. */
export const selectNear = (id: string) => select(id, copyNear(id));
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
export function setFrames(
  frames: readonly number[],
  frame?: number,
  frameStates?: readonly string[],
) {
  const { frameWidth } = state;
  const nearest = frames.reduce(
    (best, width, i) =>
      Math.abs(width - frameWidth) < Math.abs(frames[best] - frameWidth)
        ? i
        : best,
    0,
  );
  const next = frame ?? nearest;
  setState({
    below: undefined,
    frames,
    frame: next,
    frameWidth: frames[next],
    frameStates,
  });
}
export const hover = (hovered: string) => {
  if (hovered !== state.hovered) setState({ hovered });
};
export const setMode = (mode: Mode) => {
  if (mode === state.mode) return;
  settleInput();
  setState({
    mode,
    hovered: "",
    editing: keptText(),
    tool: undefined,
    passing: false,
  });
  // The app had the keyboard. Now the single letters are shortcuts again.
  if (mode === "design" && document.activeElement?.matches("iframe"))
    document.querySelector<HTMLElement>(".viewport")?.focus();
};
export const setPanel = (slot: PanelSlot, patch: Partial<PanelState>) =>
  setState({
    panels: { ...state.panels, [slot]: { ...state.panels[slot], ...patch } },
  });
/** Why nothing happened, with the step that helps. */
export const explain = (text: string, way?: Way) =>
  setState({ notice: { tone: "info", text, way } });
/** Choose a component to insert here, or next to the selection. */
export function openInsert(insertAt?: Place) {
  if (!denied()) setState({ dialog: "insert", insertAt });
}
export const notify = (
  text: string,
  tone: "error" | "info" = "info",
  title?: string,
) => setState({ notice: { tone, text, title } });

/** Layers of the version before the edit to select afterwards, or what the edit added. */
type Follow = "new" | readonly string[] | undefined;
export type RunOptions = {
  /** The version the IDs belong to. */
  at?: string;
  follow?: Follow;
  summary?: string;
  /** The step in the history that this completes. */
  extend?: string;
  /** A file that comes with it, for `runCode`. */
  create?: { path: string; source: string };
  /** Edits of style sheets that are saved in the same step. Outside of drafts only. */
  beside?: EditOptions["beside"];
};

/** How long the canvas may take to show what an edit selects. */
const ARRIVAL_MS = 10_000;
/** The same once the app is known to have a problem, because it may never do then. */
const BROKEN_MS = 3000;
/** Ends when the canvas shows what the last edit selects. */
let arriving: Promise<void> | undefined;
/** Actions that wait for that, the last one at the end. */
let waiting: Promise<void> | undefined;
/** Another screen that is on its way. */
let coming: Promise<void> | undefined;
/** Until this ends, the keys are about the screen that somebody chose, and not about the last one. */
export function screenComes(done: Promise<unknown>) {
  const mine: Promise<void> = done
    .then(
      () => {},
      () => {},
    )
    .then(() => {
      if (coming === mine) coming = undefined;
    });
  coming = mine;
}
/** Whether the canvas still shows the screen that somebody just left. */
export const screenLeaves = () => !!coming;
/** Whether something else will be selected in a moment, also if nothing is now. */
export const selectionArrives = () => !!(waiting ?? coming ?? arriving);
/**
 * Does something with the selection once the canvas shows what the last edit selects, in the order
 * of the calls. A key right after Ctrl/Cmd+G is about the new group, not about what is in it now.
 */
export function onSelection(action: () => unknown) {
  if (!selectionArrives()) return void action();
  const mine = (waiting ?? Promise.resolve())
    .then(() => coming)
    .then(() => arriving)
    .then(action)
    .then(
      () => {},
      () => {},
    )
    .then(() => {
      if (waiting === mine) waiting = undefined;
    });
  waiting = mine;
}
/** Ends when the canvas shows this version, or a selection made by hand makes that pointless. */
async function shownOnCanvas(revision: string, picked: number) {
  const start = Date.now();
  const inTime = () =>
    Date.now() - start <
    (session.getState().diagnostics.length ? BROKEN_MS : ARRIVAL_MS);
  const shows = () =>
    state.model.revision === revision ||
    session.getState().revision !== revision;
  while (!shows() && picked === picks && inTime())
    await new Promise((resolve) => setTimeout(resolve, 10));
}
/** Waits until the canvas shows the last edit. False if somebody went on to something else. */
export async function canvasSettles() {
  const { revision } = session.getState();
  const picked = picks;
  await shownOnCanvas(revision, picked);
  return picked === picks && state.model.revision === revision;
}
/** Wait for an edit and keep the selection, which moves to something else with `follow`. */
function finish(
  saving: Promise<EditResult>,
  before: { layers: Layer[]; at: string },
  follow?: Follow,
) {
  const done = settleEdit(saving, before, follow);
  if (!follow) return done;
  const picked = picks;
  const shown = done
    .then(async (saved) => {
      if (saved) await shownOnCanvas((await saving).revision, picked);
    })
    .then(() => {
      if (arriving === shown) arriving = undefined;
    });
  arriving = shown;
  return done;
}
/** Wait for an edit and keep the selection. The edit server explains a refusal in `state.edit`. */
async function settleEdit(
  saving: Promise<EditResult>,
  before: { layers: Layer[]; at: string },
  follow?: Follow,
) {
  const started = picks;
  const { notice } = state;
  if (notice?.tone === "error") setState({ notice: undefined });
  const old = notice?.tone === "info" && noticed < acts ? notice : undefined;
  try {
    const { revision, nodes, kept } = await saving;
    // It was about something that somebody did before this.
    if (old && state.notice === old) setState({ notice: undefined });
    if (kept)
      notify(
        `${nameOf(kept)} stays, because it was changed or something else uses it.`,
      );
    if (started !== picks || !follow) return true;
    // The canvas may not show the edit yet. An undo selects this again.
    rememberSelection();
    const after = modelAt(revision);
    if (follow !== "new") anchor = { ids: follow, revision: before.at };
    else if (after)
      anchor = {
        ids: newLayers(before.layers, after.layers, nodes).filter(Boolean),
        revision,
      };
    setState({
      ...selecting(selectionIn(state.model)),
      instance: 0,
      pick: state.pick + 1,
    });
    return true;
  } catch {
    return false;
  }
}

/** An edit waits for another window, but not for an agent. */
export function run(
  command: EditCommand | EditCommand[],
  options: RunOptions = {},
) {
  const { at = state.model.revision } = options;
  // The session keeps values by itself until it is connected again.
  if (!state.edit.connected && setsValues(command))
    return runNow(command, options);
  return (
    onceFree([], options.summary ?? named(command, at), () =>
      runNow(command, { ...options, at }),
    ) ?? runNow(command, options)
  );
}
const named = (command: EditCommand | EditCommand[], at: string) =>
  session.describe(flat(command), (modelAt(at) ?? state.model).layers);
const flat = (command: EditCommand | EditCommand[]) =>
  [command]
    .flat()
    .flatMap((c) => (c.type === "batch" ? c.commands : [c])) as NodeCommand[];
const setsValues = (command: EditCommand | EditCommand[]) =>
  flat(command).every(isValue);
// Edits run one at a time. Each may use the IDs of the version it was made for.
function runNow(
  command: EditCommand | EditCommand[],
  options: RunOptions = {},
): Promise<boolean> {
  const { at = state.model.revision, follow, summary, extend } = options;
  const { beside } = options;
  const { layers } = modelAt(at) ?? state.model;
  const twins = twinsOf(flat(command), layers);
  const all = twins.length ? [...flat(command), ...twins] : command;
  const scoped = Array.isArray(all)
    ? all.map((c) => withScope(c, layers))
    : withScope(all, layers);
  // The name of a state goes with the label that it was made from.
  const single = flat(scoped);
  const renames = renamesFor(single, layers, sourceAt(at));
  const values = !renames.length && setsValues(single);
  if (!leaving && denied(values)) return Promise.resolve(false);
  return finish(
    renames.length || beside
      ? session.applyCode([...single, ...renames], {
          at,
          summary: summary ?? session.describe(single, layers),
          extend,
          beside,
          free: leaving,
        })
      : session.apply(scoped, { at, summary, extend, free: leaving }),
    { layers, at },
    follow,
  );
}
/** Empty if nobody knows it any more. */
const sourceAt = (revision: string) =>
  revision === state.model.revision
    ? state.source
    : (knownVersion(revision)?.source ?? "");

/** Write code that Studio made up from a choice in the interface. */
export function runCode(
  commands: readonly AnyCommand[],
  summary: string,
  at = state.model.revision,
  options: Pick<RunOptions, "follow" | "extend" | "create" | "beside"> = {},
): Promise<boolean> {
  const later = onceFree([], summary, () =>
    runCode(commands, summary, at, options),
  );
  if (later) return later;
  const { follow, extend, create, beside } = options;
  const { layers } = session.modelOf(at) ?? state.model;
  if (denied()) return Promise.resolve(false);
  return finish(
    session.applyCode(commands, { at, summary, extend, create, beside }),
    { layers, at },
    follow,
  );
}

let unsent: () => Promise<unknown> | undefined = () => undefined;
/** Tells about edits that were asked for and not sent yet, which undo has to wait for. */
export const beforeUndo = (wait: typeof unsent) => void (unsent = wait);
// Edits that are still being saved can be undone as well. The session waits for them.
export async function undo() {
  await unsent();
  // So is what still waits for its selection.
  await waiting;
  await coming;
  await takeStep("undo");
}
/** Ends when every edit that was asked for is saved, or refused. */
export async function settleEdits() {
  settleInput();
  await unsent();
  await waiting;
  await session.settled();
}
export async function redo() {
  if (coming) await coming;
  await takeStep("redo");
}
type Travel = "undo" | "redo";
/**
 * Undo and redo stay in the open file, because a change of another one would go unnoticed. A step
 * there is only offered.
 */
async function takeStep(op: Travel): Promise<void> {
  const later = onceFree([], op === "undo" ? "Undo" : "Redo", () =>
    takeStep(op),
  );
  if (later) return void (await later);
  const reviewing = isReviewing(state);
  const { canUndo, canRedo, busy } = state.edit;
  if (!(op === "undo" ? canUndo : canRedo) && !busy) {
    if (denied()) return;
    if (!reviewing) return noStep(op);
    if (op === "undo")
      notify("Nothing of yours to undo. Discard takes back the whole draft.");
    return;
  }
  if (denied()) return;
  const going = session[op]();
  if (!(await finish(alsoIn(op, going), here()))) {
    if (reviewing || state.edit.error?.code !== "history_not_found") return;
    // The server knew before this page that somebody saved the file.
    await session.hearsWhy();
    if (lostStep(op)) session.dismiss();
    return noStep(op);
  }
  if ((await going).entry) setState({ stuck: undefined });
  else if (!reviewing) noStep(op);
}
/** Whether a file of a step is not there any more, so that nothing in it can be taken back. */
export const isWithout = ({ documents }: HistoryEntry) =>
  documents.some(
    (d) => session.client.state?.documents[d.document]?.deleted === true,
  );
const isMine = (e: HistoryEntry) =>
  e.owner === session.client.session &&
  e.documents.some((d) => d.document === session.document);
/** The last step in this file that a save outside Studio ended. */
const lostStep = (op: Travel) =>
  session.client
    .state!.history.lost.filter(
      (e) => isMine(e) && e.undone === (op === "redo"),
    )
    .at(-1);
/** Says why the open file stays as it is. */
function noStep(op: Travel) {
  const { entries } = session.client.state!.history;
  const gone = lostStep(op);
  // There would be nothing to redo after a later edit anyway.
  const over =
    op === "redo" && entries.some((e) => isMine(e) && e.at > (gone?.at ?? 0));
  const entry = (!over && gone) || session.stepElsewhere(op);
  const waiting = entry === gone ? undefined : session.waitingStep(op);
  if (entry) setState({ stuck: { op, entry, gone: entry === gone, waiting } });
}
/** Takes the step that `takeStep` offered, and returns the file to show. */
export async function takeOffered() {
  const { stuck } = state;
  if (!stuck || stuck.gone || heldByDraft() || deniedOffline()) return;
  const { op, entry } = stuck;
  setState({ stuck: undefined });
  // It can be over since, or somebody else has the file. The edit server tells why then.
  if (await finish(session[op](entry), here())) return entry.documents[0].path;
}
/** Tells about the files of a step that the canvas does not show. */
function alsoIn(op: Travel, going: Promise<EditResult>) {
  going.then(
    ({ entry }) => {
      const others = entry?.documents.filter(
        (d) => d.document !== session.document,
      );
      if (!others?.length) return;
      const files = others.map((d) => nameOf(d.path)).join(", ");
      const what = op === "undo" ? "Undid" : "Redid";
      const also = entry!.documents.length > others.length ? "also " : "";
      notify(`${what} “${entry!.summary}” ${also}in ${files}.`);
    },
    () => {},
  );
  return going;
}
/** Do what the edit server refused because somebody else changed the same layers since. */
export function undoAnyway() {
  const { anyway } = state.edit.error ?? {};
  const entry = session.client.state?.history.entries.find(
    (e) => e.id === anyway?.entry,
  );
  if (!anyway || !entry || heldByDraft() || denied()) return;
  const agreed = { force: true, changed: anyway.changed };
  return finish(session[anyway.op](entry, agreed), here());
}
/** Makes the edits that were refused because their file is read-only. */
export const saveAnyway = () => session.overwrite();
/** Undoes a step whose new file was changed since, once somebody said what becomes of that. */
export async function undoChanged(changed: "bring_back" | "keep") {
  const { entry: id } = state.edit.error?.changed ?? {};
  const entry = session.client.state?.history.entries.find((e) => e.id === id);
  if (!entry || heldByDraft() || denied()) return;
  await finish(session.undo(entry, { changed }), here());
}
/** Steps from before a draft can only be taken back once somebody decided about it. */
function heldByDraft() {
  if (!isReviewing(state)) return false;
  notify("Save or discard the draft first.");
  return true;
}
/** Undo or redo one entry of the history with everything it changed. */
export function travel(entry: HistoryEntry) {
  const shown = entry.documents.some((d) => d.document === session.document);
  if (deniedOffline() || (shown && (heldByDraft() || denied()))) return;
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
const paintOf = (id: string) => nodeOf(id)?.look.paint;
/** A layer of an earlier version as it is now, with what is still being saved. */
function nowOf(id: string, at: string) {
  const newest = layerById(state, current(id, at));
  return newest && withPending(newest);
}
const classCommands = (
  id: string,
  changes: readonly ClassChange[],
): NodeCommand[] => changes.map((change) => ({ type: "class", id, ...change }));
/** What somebody did to a class list as a text. The other classes stay what they are by then. */
function typedClasses(
  id: string,
  value: AnyValue | undefined,
  layer: Layer | undefined,
): NodeCommand[] {
  const changes =
    typeof value === "string"
      ? classChanges(splitClassList(classList(layer)), splitClassList(value))
      : undefined;
  return changes?.length
    ? classCommands(id, changes)
    : [command(id, "className", value as AnyValue)];
}
/** Changes classes of a layer, or of every one in a group, as a single undo step. */
export function editClasses(
  id: string,
  change: ClassChange,
  at = state.model.revision,
) {
  clearPreview();
  const commands = idsOf(id).flatMap((id) => {
    const layer = nowOf(id, at);
    const now = splitClassList(classList(layer));
    const next = changeClasses(now, change);
    return layer && next.join(" ") === now.join(" ")
      ? []
      : classCommands(id, [change]);
  });
  return commands.length ? runChoice(commands, { at }) : Promise.resolve(true);
}
/**
 * The commands that set properties of a layer. While editing for narrow elements, responsive ones
 * go to the rule for them, which is made or removed as needed. `at` is the version that `id` and
 * `layer` are from.
 */
export function propCommands(
  id: string,
  given: Record<string, AnyValue>,
  at = state.model.revision,
  layer = layerById(state, current(id, at)),
  /** The layer whose classes the commands change, such as the one from before a drag. */
  from?: Layer,
): NodeCommand[] {
  const { below } = state;
  // A border is written as a whole. The rest of it is as it is now, or an edit that was saved since
  // `at` would be undone.
  const now = nowOf(id, at) ?? layer;
  const { className, ...values } = wholeValues(now, given, () =>
    paintOf(now?.id ?? id),
  );
  const field = layer?.fields.find((f) => f.kind === "breakpoints");
  const known = field && !field.locked ? responsiveFields(field) : {};
  const all = Object.entries(values);
  const own = all.filter(
    ([name]) => below !== undefined && Object.hasOwn(known, name),
  );
  const named = all.filter(([name]) => !isUtility(layer, name));
  const said = all.filter((entry) => !named.includes(entry));
  const rest = named
    .filter((entry) => !own.includes(entry))
    .map(([name, value]) =>
      command(id, sourceName(layer, name), toSource(layer, name, value)),
    );
  if ("className" in given)
    rest.push(
      // Whoever typed it saw the version of then.
      ...typedClasses(
        id,
        className,
        from ?? (at === state.model.revision ? now : layer),
      ),
    );
  if (layer && said.length)
    rest.push(
      ...classCommands(
        id,
        utilitiesFor(
          from ?? now ?? layer,
          Object.fromEntries(said) as Record<string, Value | undefined>,
        ),
      ),
    );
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
  extend?: string,
) =>
  setEach(
    idsOf(id).map((id) => [id, values]),
    at,
    extend,
  );
/** Write different values to several elements as a single undo step. */
export function setEach(
  entries: readonly (readonly [id: string, values: Record<string, AnyValue>])[],
  at = state.model.revision,
  extend?: string,
) {
  const { layers } = modelAt(at) ?? state.model;
  const commands = entries.flatMap(([id, given]) => {
    const layer = layers.find((l) => l.id === id);
    // The rest of a border is as it is now. It can be newer than what somebody began to type in.
    const now = nowOf(id, at) ?? layer;
    const values = wholeValues(now, given, () => paintOf(now?.id ?? id));
    const pending =
      at === state.model.revision
        ? pendingValues(unsaved(state), id, classList(layer))
        : {};
    const shown = layer && layerNow(layer);
    const changed = Object.entries(values).flatMap(([name, chosen]) => {
      const field = partOf(shown, name);
      // Choosing what applies anyway leaves nothing in the code, unless it undoes something else.
      const usual =
        state.below === undefined &&
        // In a rule it overrides what the element has otherwise.
        !splitName(name).path.length &&
        (field?.kind === "choice" || field?.kind === "boolean") &&
        field.default !== undefined &&
        chosen === field.default;
      const value = usual ? undefined : chosen;
      const given = sourceName(layer, name);
      const before =
        given in pending
          ? fromSource(layer, name, pending[given])
          : isUtility(layer, name)
            ? partOf(now, name)?.value
            : field?.value;
      return field && !field.locked && (before !== value || field.parts)
        ? [[name, value] as const]
        : [];
    });
    return changed.length
      ? propCommands(id, Object.fromEntries(changed), at, layer)
      : [];
  });
  clearPreview();
  return commands.length
    ? runChoice(commands, { at, extend })
    : Promise.resolve(true);
}

let returning: Promise<void> | undefined;
let restoring: Promise<void> | undefined;
/** Ends when the source is what it was before a drag that was cancelled. */
export const rollback = () => restoring;
/** Ends when the canvas no longer shows a drag that was cancelled, or undefined if it does not. */
export const cancelling = () => returning;
function abandon(gesture: { cancel(): Promise<void> }) {
  // An edit can go on without a rollback that failed. It hears of the reason itself.
  const back: Promise<void> = gesture
    .cancel()
    .catch(() => {})
    .then(() => {
      if (restoring === back) restoring = undefined;
      // No other draft of the drag comes now, so the frames can show whatever does.
      draw();
    });
  restoring = back;
  const mine = back.then(async () => {
    const shown = () => state.model.revision === state.edit.savedRevision;
    // The screen may never get there, for example if it throws now.
    for (let i = 0; i < 50 && !shown(); i++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    // The frame may still draw the drag, and then its measurements are those of the drag.
    draw();
    await dom.link?.measure();
    if (returning === mine) returning = undefined;
  });
  returning = mine;
}

export type PropsDrag = {
  touch(): void;
  /** Show these values, which replace the earlier ones of this drag. */
  update(values: Record<string, Value>): void;
  commit(): Promise<boolean>;
  cancel(): void;
  /** Whether there was anything to show yet. */
  started(): boolean;
};
/** Change properties of one element or a group many times and save once. */
export function dragProps(id: string, summary?: string): PropsDrag {
  const at = state.model.revision;
  // Each position is about the classes from before the drag, and not about those of the last one.
  const before = new Map(idsOf(id).map((id) => [id, nowOf(id, at)]));
  const drag = dragEdit(summary, true);
  return {
    ...drag,
    update: (values) =>
      drag.update(
        [...before].flatMap(([id, from]) =>
          propCommands(id, values, at, undefined, from),
        ),
      ),
  };
}

/** A drag that nobody may do now. */
const still = {
  update() {},
  touch() {},
  commit: async () => false,
  cancel() {},
  started: () => false,
};
let shows = () => true;
/** Whether the canvas shows what a drag asked for last. */
export const dragShown = () => shows();
/**
 * Try arrangements in the running app and save the last one. IDs are those from the start. With
 * `live`, only the canvas follows the pointer. The state has the first position and those where
 * the pointer rests.
 */
export function dragEdit(summary?: string, live = false) {
  if (denied()) return still;
  const before = here();
  let gesture: ReturnType<EditSession["gesture"]> | undefined;
  shows = () => gesture?.shown() ?? true;
  return {
    update(commands: NodeCommand[]) {
      const quiet = live && !!gesture;
      gesture ??= session.gesture({ at: before.at, summary, drawn: true });
      gesture.update(
        commands.map((c) => withScope(c, before.layers)),
        { quiet },
      );
      if (live) drawLive();
    },
    /** The same arrangement, with what is dragged elsewhere under the pointer. */
    touch() {
      gesture?.touch();
      drawLive();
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
  if (index >= 0 || state.edit.busy) return state.selection[index] ?? "";
  const before = (session.modelOf(revision) ?? knownVersion(revision)?.model)
    ?.layers;
  return before ? follow(before, state.model.layers, id) : "";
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
  return before && after ? follow(before, after, id) : "";
}
/** Show a dialog, drawer or menu open while designing, or stop that. */
export function toggleOpened(id: string) {
  const { ids, revision, fresh } = state.opened;
  setState({
    opened: {
      lent: [],
      ids: ids.includes(id) ? ids.filter((o) => o !== id) : [...ids, id],
      fresh: fresh?.filter((o) => o !== id),
      revision,
    },
  });
}
/** Show what was just inserted, until something outside of it is selected. */
export function openFresh(id: string) {
  const { opened } = state;
  if (opened.ids.includes(id)) return;
  const fresh = [...(opened.fresh ?? []), id];
  setState({ opened: { ...opened, ids: [...opened.ids, id], fresh } });
}
/**
 * Open the dialogs around a container that something is dragged into, so that its place can be
 * seen, and close those of the last call again. `keepOpened` leaves them open.
 */
export function lendOpened(container?: string, at = state.model.revision) {
  const { ids, lent } = state.opened;
  const { layers } = session.modelOf(at) ?? state.model;
  const own = ids.filter((id) => !lent.includes(id));
  const next = (container ? pathTo(layers, container) : [])
    .filter((l) => closable.includes(l.name) && !isExpanded(l))
    .flatMap((l) => nameIn(l.id, at, state.model.revision) || [])
    .filter((id) => !own.includes(id));
  if (next.join() !== lent.join())
    setState({
      opened: { ...state.opened, ids: [...own, ...next], lent: next },
    });
}
export function keepOpened() {
  if (state.opened.lent.length)
    setState({ opened: { ...state.opened, lent: [] } });
}
/** A name as part of a line in the history. */
const short = (name: string) => name.slice(0, 60);
const calledLayer = (id: string) => {
  const layer = layerById(state, id);
  return layer ? short(nameOfLayer(layer)) : "a layer";
};
/** What an action does to layers, as a line in the history. */
export const summaryOf = (what: string, ids: readonly string[]) =>
  `${what} ${ids.length > 1 ? `${ids.length} layers` : calledLayer(ids[0])}`;
/** Move layers into a container. */
export function moveInto(ids: readonly string[], place: Place) {
  const { layers } = state.model;
  const commands = withSpaces(layers, moveCommands(layers, ids, place));
  if (commands.length)
    return run(commands, { summary: summaryOf("Move", ids) });
}
/** Copy layers of this screen to a container and select the copies. */
export function copyInto(
  ids: readonly string[],
  place: Place,
  summary = summaryOf("Copy", ids),
) {
  const { layers } = state.model;
  const copies = copyCommands(layers, ids, place);
  const follow = outermost(layers, ids);
  // The IDs are those of the copies by then.
  const own = ownStates(layers, ids, state.source);
  if (!own.commands.length) return run(copies, { follow, summary });
  const scoped = copies.map((c) => withScope(c, layers));
  const done = runCode(
    [...scoped, ...own.commands],
    summary,
    state.model.revision,
    { follow },
  );
  void done.then((saved) => saved && tellOwn(own.names));
  return done;
}
const tellOwn = (names: readonly string[]) =>
  notify(
    `The copy has ${names.length > 1 ? "states" : "a state"} of its own: ${names.join(", ")}. To share one, choose it under State.`,
  );
/**
 * Goes on after copies were dragged to their place: they get states of their own in the same step
 * of the history.
 */
export async function separateCopies(
  ids: readonly string[],
  at: string,
  saved: Promise<boolean>,
) {
  if (!(await saved)) return;
  const { id: extend, documents } = session.nextStep("undo") ?? {};
  const revision = session.getState().revision;
  const model = session.modelOf(revision);
  const source = documents && session.client.state?.documents[session.document];
  if (!model || source?.revision !== revision) return;
  const copies = ids.flatMap((id) => session.resolve(id, at, revision) ?? []);
  const own = ownStates(model.layers, copies, source.source);
  if (!own.commands.length) return;
  const summary = summaryOf("Copy", ids);
  if (await runCode(own.commands, summary, revision, { extend }))
    tellOwn(own.names);
}

/** Add a palette item to a container and select it. A closed dialog opens to show it. */
export function insert(
  parent: string,
  name: string,
  index?: number,
  slot?: string,
) {
  if (!isStill(state)) {
    lendOpened(parent);
    keepOpened();
  }
  return run(
    { type: "insert", id: parent, name, index, slot },
    { follow: "new" },
  );
}

/** Whether an element can be removed or moved without changing other code. */
export const isLoose = (layer: Layer | undefined) => layer?.index !== undefined;
/** Whether it can be deleted, which also works for one of the two branches of a condition. */
export const isRemovable = (layer: Layer | undefined) =>
  isLoose(layer) || !!layer?.removable || layer?.prop !== undefined;
/** Whether it can move to another container, which also works for the value of a property. */
export const isMovable = (layer: Layer | undefined) =>
  isLoose(layer) || layer?.prop !== undefined;

/** What somebody can do about a layer that has to stay. */
export function wayAround(layer: Layer | undefined): Way | undefined {
  if (!layer) return;
  const { by } = layer.placement ?? {};
  const around = parentOf(state.model.layers, layer.id);
  if (around && (layer.prop !== undefined || by === "prop"))
    return {
      label: `Select ${nameOfLayer(around)}`,
      run: () => selectNear(around.id),
    };
  // One that shows something is the whole component, and takes others next to it in a container.
  if (by === "root" && !layer.scoped)
    return {
      label: usesNox() ? "Wrap in a Stack" : "Wrap in a div",
      run: () => void wrapLayers([layer.id], usesNox() ? "Stack" : "div"),
    };
}
const explainFixed = (layer: Layer | undefined) =>
  explain(whyFixed(layer), wayAround(layer));
/** Why a layer cannot be moved, copied or deleted. */
export function whyFixed(layer: Layer | undefined) {
  const { by, reason } = layer?.placement ?? {};
  if (layer?.prop !== undefined)
    return `It is the ${layer.prop} of the layer around it, which holds one element. Drag it to another container in Layers first.`;
  if (by === "drawing")
    return "This is a part of a drawing. Select the drawing to change its size and colors, and the source to change its shapes.";
  if (by === "root")
    return state.component
      ? `This is all that ${state.component} shows, so it stays where it is. Put a container around it to have something next to it, or go back to the screen to move or delete the whole component.`
      : `This is all that the screen shows, so it stays where it is. Put a container around it to have something next to it.`;
  if (by === "prop")
    return "This is a property of the layer around it. Select that one to change it.";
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
  else explainFixed(layerById(state, fixed ?? ""));
  return false;
}
/** A component of the app has no property for a name, unless its code says so. */
export const canRename = (layer: Layer) => !layer.local && !layer.external;
/** Type a name in Layers, if the name is not up to code. */
export function startRename(id: string, canvas = false) {
  const layer = layerById(state, id);
  if (!layer || state.mode !== "design" || denied()) return;
  if (!canRename(layer))
    return notify(
      `A use of ${layer.name} is called like its component. Its own properties tell it from others.`,
    );
  if (nameField(layer)?.locked)
    return notify("Code decides this layer's properties, so it has no name.");
  const { left } = state.panels;
  if (!left.open || left.tab !== "layers" || state.bare)
    setState({
      bare: false,
      panels: {
        ...state.panels,
        left: { ...left, open: true, tab: "layers" },
      },
    });
  setState({ renaming: { id, canvas } });
}
/** Give a layer a name. Without one it is called like its component. */
export function nameLayer(id: string, name: string) {
  const layer = layerById(state, id);
  const { revision } = state.model;
  const next = name.trim().replace(/\s+/g, " ");
  if (!layer || next === (nameField(layer)?.value ?? "")) return;
  const own = next && next !== layer.name ? next : undefined;
  if (own === undefined && nameField(layer)?.value === undefined) return;
  const summary = own
    ? `Rename ${calledLayer(id)} to ${short(own)}`
    : `Remove the name ${calledLayer(id)}`;
  return whenFree(async () => {
    const now = nameIn(id, revision, state.model.revision);
    if (now) return runNow(command(now, nameAttribute, own), { summary });
    notify(`The layer is gone, so it is not called “${short(next)}”.`, "error");
    return false;
  });
}
/** Layers that are being removed. The canvas shows them until that is saved. */
let doomed: { ids: readonly string[]; revision: string }[] = [];
const isDoomed = (id: string) =>
  doomed.some(({ ids, revision }) =>
    ids.some((d) => nameIn(d, revision, state.model.revision) === id),
  );
/** Whether a layer is going to be removed once somebody else is done with the file. */
const isRemoved = (id: string) =>
  state.waits.some(
    (w) =>
      w.said?.startsWith(REMOVE) &&
      w.ids?.some((d) => nameIn(d, w.at, state.model.revision) === id),
  );
/**
 * Remove layers and select nothing, or `next`. The selection changes at once, so that pressing
 * Delete again does not reach the same layer, and never the container around it.
 */
export const removeLayers = (
  given: readonly string[],
  next: readonly string[] = [],
  /** What goes with them in the same step, such as an import. */
  also: readonly CodeCommand[] = [],
) =>
  onOutermost(
    // Pressing Delete twice while another window has the file is about the same layers.
    given.filter((id) => !isDoomed(id) && !isRemoved(id)),
    true,
    REMOVE,
    async (all) => {
      const { revision } = state.model;
      const ids = all.filter((id) => !isDoomed(id));
      if (!ids.length || denied() || !areLoose(ids, isRemovable)) return false;
      const mine = { ids, revision };
      doomed.push(mine);
      selectAll(next);
      const chosen = picks;
      const commands = ids.map((id) => ({ type: "remove" as const, id }));
      const summary = summaryOf("Remove", ids);
      const removed = await (also.length
        ? runCode([...commands, ...also], summary, revision)
        : run(commands, { at: revision, summary }));
      doomed = doomed.filter((d) => d !== mine);
      if (!removed && chosen === picks)
        selectAll(
          ids.flatMap((id) => nameIn(id, revision, state.model.revision) || []),
        );
      return removed;
    },
    true,
  );
/** The sibling to go on with after layers are removed: the next one, or else the one before. */
export function neighborOf(given: readonly string[]) {
  const { layers } = state.model;
  const ids = outermost(layers, given);
  const siblings = siblingsOf(layers, ids.at(-1) ?? "");
  const last = siblings.findIndex((l) => l.id === ids.at(-1));
  const stays = ({ id }: Layer) => !ids.includes(id) && !isDoomed(id);
  return (
    siblings.slice(last + 1).find(stays) ??
    siblings.slice(0, Math.max(0, last)).reverse().find(stays)
  );
}

let editors = 0;
/** What is in the editor now. Every key would be too much for the state. */
let typed: { key: number; text: string } | undefined;
export const typeText = (key: number, text: string) =>
  void (typed = { key, text });
export const typedIn = ({ key, draft, value }: TextEdit) =>
  typed?.key === key ? typed.text : (draft ?? value);
const textIn = (model: Model, id: string, name: string) => {
  const field = model.layers[indexOf(model.layers, id)]?.fields.find(
    (f) => f.name === name,
  );
  if (!field || field.locked) return undefined;
  const text = String(field.value ?? "");
  // The spaces that separate it from what is next to it stay as they are.
  return isRun(name) ? text.trim() : text;
};
/** Type into a text of a layer on the canvas. */
export function startText(
  id: string,
  field: string,
  more: Pick<TextEdit, "draft" | "added" | "nth"> = {},
) {
  const value = textIn(state.model, id, field);
  if (value === undefined) return;
  const { instance } = state;
  setState({
    editing: { key: ++editors, id, field, instance, value, ...more },
  });
}
/** The name that is being typed belongs to the same layer in another version of the file. */
function followName(
  renaming: NonNullable<StudioState["renaming"]>,
  model: Model,
) {
  const { revision } = state.model;
  const id = nameIn(renaming.id, revision, model.revision, model);
  return id === renaming.id ? renaming : id ? { ...renaming, id } : undefined;
}
/** What cannot be saved now stays until somebody decides about it. */
const keptText = () => (state.editing?.lost ? state.editing : undefined);
/** Goes on with an edit in another version of the file. */
function followText(edit: TextEdit, model: Model): TextEdit | undefined {
  const { revision } = state.model;
  if (revision === model.revision) return edit;
  const id = edit.id && nameIn(edit.id, revision, model.revision, model);
  const now = id ? textIn(model, id, edit.field) : undefined;
  const untouched = typedIn(edit) === edit.value;
  if (now === undefined) {
    if (untouched) return void textTaken();
    return { ...edit, id: "", lost: "gone", now };
  }
  if (now === edit.value)
    return {
      ...edit,
      id,
      now: undefined,
      lost: edit.lost === "waits" ? "waits" : undefined,
    };
  if (untouched) return { ...edit, id, key: ++editors, value: now };
  return { ...edit, id, lost: "changed", now };
}
/** Save a text. If that fails, the editor comes back with it. */
export async function saveText(edit: TextEdit, text: string) {
  const { revision } = state.model;
  setState({ editing: undefined });
  const { id, field } = edit;
  if (text === (edit.now ?? edit.value)) return;
  const raw = layerById(state, id)?.fields.find((f) => f.name === field)?.value;
  const next = isRun(field) ? keepEdges(String(raw ?? ""), text) : text;
  const mark = session.refusalMark;
  if (await setProps(id, { [field]: next }, revision, edit.added)) return;
  const there = nameIn(id, revision, state.model.revision);
  const now = there ? textIn(state.model, there, field) : undefined;
  const lost =
    now === undefined ? "gone" : now === edit.value ? "refused" : "changed";
  // The editor explains it, next to what was typed.
  if (lost !== "refused") session.takeRefusals(mark);
  if (state.editing) return;
  setState({
    editing: { ...edit, key: ++editors, id: there, draft: text, lost, now },
  });
}
/** What an action on layers starts with: the outermost ones, and the consent to change them. */
function onOutermost(
  given: readonly string[],
  place: boolean,
  /** What it does to them, such as “Duplicate”. */
  what: string,
  act: (ids: string[], layers: Layer[]) => unknown,
  remove = false,
): Promise<boolean> | undefined {
  if (!given.length) return;
  const said = summaryOf(what, outermost(state.model.layers, given));
  const later = onceFree(given, said, (ids) =>
    onOutermost(ids, place, what, act, remove),
  );
  if (later) return later;
  const ids = outermost(state.model.layers, given);
  const open = potentialLayers();
  const fixed = ids.find((id) => {
    const layer = open[indexOf(open, id)];
    return place && !isLoose(layer) && !isRemovable(layer);
  });
  // Nobody has to agree to something that does not work anyway.
  if (fixed !== undefined) {
    explainFixed(layerById(state, fixed));
    return;
  }
  return consented(
    ids,
    place,
    said,
    () => act(ids, state.model.layers),
    remove,
  );
}
/** Copy layers next to themselves and select the copies. */
export const duplicateLayers = (given: readonly string[]) =>
  onOutermost(given, true, "Duplicate", (ids, layers) => {
    if (!areLoose(ids)) return;
    const places = ids.map((id) => layerById(state, id)!.index!);
    const parent = parentOf(layers, ids[0])?.id;
    const { commands } = ownStates(layers, ids, state.source);
    if (
      parent &&
      (commands.length || ids.length > 1) &&
      areSiblings(layers, ids)
    )
      return copyInto(
        ids,
        { parent, index: Math.max(...places) + 1 },
        summaryOf("Duplicate", ids),
      );
    return run(
      ids.map((id) => ({ type: "duplicate", id })),
      { follow: "new", summary: summaryOf("Duplicate", ids) },
    );
  });
/** Put a new container around layers of one parent. */
export const wrapLayers = (
  given: readonly string[],
  name: string,
  source?: string,
) =>
  onOutermost(given, false, "Wrap", (ids, layers) => {
    const commands = wrapCommands(layers, ids, name, source);
    if (commands)
      return run(commands, {
        follow: "new",
        summary: `${summaryOf("Wrap", ids)} in ${labelOfItem(name)}`,
      });
  });
/** Ask for the name of a component that these layers become. */
export const askComponent = (given: readonly string[]) =>
  onOutermost(given, false, "Make a component of", () =>
    setState({ dialog: "component" }),
  );
/** Ask which value of a layer becomes a property of the open component. */
export const askProperty = (id: string) =>
  consented([id], false, summaryOf("Make a property of", [id]), ([id]) => {
    select(id);
    setState({ dialog: "property" });
  });
/** Remove a container and leave its children in its place. */
export const unwrapLayer = (id: string) =>
  onOutermost([id], false, "Unwrap", ([id], layers) =>
    run(
      { type: "unwrap", id },
      {
        follow: childrenOf(layers, id).map((l) => l.id),
        summary: `Unwrap ${calledLayer(id)}`,
      },
    ),
  );
/** Turn containers into another kind. Properties that both have stay. */
export const retagLayers = (given: readonly string[], name: string) =>
  onOutermost(given, false, "Change", (ids) =>
    run(
      ids.map((id) => ({ type: "retag", id, name })),
      { summary: `${summaryOf("Change", ids)} to ${labelOfItem(name)}` },
    ),
  );
export const labelOfItem = (name: string) => {
  const own = ownItem(name);
  const preset = own?.presets?.findIndex((p) => p.id === name) ?? -1;
  return (
    own?.presetLabels[preset] ?? own?.label ?? paletteItem(name)?.label ?? name
  );
};
