import {
  nameAttribute,
  type Layer,
  type Model,
  type Part,
  type WireModel,
} from "../../../../tooling/catalog";
import type { ClientMessage, StudioClient } from "./client";
import { changeClasses, splitClassList } from "../source/classes";
import { Links } from "./links";
import { Refusals, type Refusal } from "./refusals";
import { matchLayers, type Match } from "./match";
import { modelOf } from "./models";
import {
  OPERATIONS,
  StudioError,
  type Diagnostic,
  type DraftFile,
  type AnyCommand,
  type Edit,
  type EditCommand,
  type HistoryEntry,
  type Lease,
  type LeaseGrant,
  type NodeCommand,
  type NodeRemap,
  type Stage,
  type Task,
} from "./protocol";
import { isActive, isAmendable, working } from "./state";

export type Problem = {
  code: string;
  message: string;
  /** Somebody else changed the same nodes since. `undo(entry)` or `redo(entry)` does it anyway. */
  anyway?: {
    op: "undo" | "redo";
    entry: string;
    /** What was already said about a file that came with it. */
    changed?: Agreed["changed"];
  };
  /**
   * The file that came with the entry was changed since, so somebody has to say what becomes of it.
   * Its content `fits` if it can go back to where it is from. `undo(entry, { changed })` goes on.
   */
  changed?: { entry: string; path: string; fits: boolean };
  /** The file is read-only. `overwrite` replaces it, for a person who wants that. */
  overwrites?: string;
};
/** What somebody agreed to. */
export type Agreed = { force?: boolean; changed?: "bring_back" | "keep" };
export type EditResult = {
  /** The revision on disk after the edit. */
  revision: string;
  /** What the nodes of the edited revision are called now. Empty after undo and redo. */
  nodes: NodeRemap[];
  /** The step that was undone or redone. Its files need not include the open one. */
  entry?: HistoryEntry;
  /** The file that came with that step and could not be taken away with it. */
  kept?: string;
};
export type EditOptions = {
  /** The revision the node IDs come from. Default: `state.revision`. */
  at?: string;
  /** Shown in the history. */
  summary?: string;
  /** The step in the history that this edit completes. One undo then takes both back. */
  extend?: string;
  /** A file that the edit needs. Undo takes it away again. Only for `applyCode`, outside of drafts. */
  create?: { path: string; source: string };
  /**
   * Edits of other files, such as a style sheet, that are saved in the same step. Asked before each
   * try, for the version that the file has then. Only for `applyCode`, outside of drafts.
   */
  beside?: () => readonly Edit[];
  /** Ends once nobody else has the file. The edit then waits for that instead of failing. */
  free?: () => Promise<void>;
  /** It waited for the server in an earlier page, and this is what it was going to do. */
  waited?: Said[];
};
/** One thing that an edit does, for a person to read. */
export type Said = { what: string; value?: string };
/** What became of edits that waited for the server. */
export type Missed = {
  /** How many of them were saved. */
  saved: number;
  /** Those that did not fit any more. */
  edits: { said: Said[]; reason?: string }[];
};
export type GestureOptions = EditOptions & {
  /**
   * The page draws properties and moves between siblings itself. The server then hears of them
   * when the pointer rests or lets go, instead of each time.
   */
  drawn?: boolean;
};

export type EditState = {
  /** False while the connection to the server is interrupted. Edits wait for it. */
  connected: boolean;
  /** The layers and properties of the working document, including anyone's draft. */
  model: Model;
  /** The revision of `model`. */
  revision: string;
  /** The text of the working document, which has syntax errors while `broken`. */
  source: string;
  /** The revision on disk. It differs from `revision` during a gesture or another task. */
  savedRevision: string;
  /** The file is gone from the disk. Nothing can be saved until it is back. */
  deleted: boolean;
  /** The working document has syntax errors. `model` is the last one without. */
  broken: boolean;
  /** Whether this session has a step to take back in this document. */
  canUndo: boolean;
  canRedo: boolean;
  /** Whether it has one in other files only. See `stepElsewhere`. */
  elsewhere: { undo: boolean; redo: boolean };
  lease: (Lease & { mine: boolean }) | null;
  /** The open task on this document, of any session. */
  pendingTask: Task | null;
  /** An edit of this client is on its way. */
  busy: boolean;
  /** How many edits of this client wait since the server was away. */
  unsent: number;
  /** Edits that waited since the server was away and could not be saved, until `forgetMissed`. */
  missed: Missed | null;
  /** What went wrong when the working document was parsed, transformed or rendered. */
  diagnostics: (Diagnostic & {
    stage: Stage | "syntax";
    /** Another session ran into it, which can show the file at another address or with other data. */
    elsewhere?: true;
  })[];
  /**
   * The source changed under an edit of this client, which was dropped. `dismiss` clears it, or an
   * edit of the same property.
   */
  conflict: Problem | null;
  /** Why the last edit was refused, which stays as long, or why undo and the like did not work. */
  error: Problem | null;
  /** The edits that were not made because of a `conflict` or an `error`, in words. */
  refused: string[];
  /**
   * Edits the rendered screen does not show yet, with the node IDs of the rendered revision.
   * Draw them on top of it. See `applyOverlay`.
   */
  overlay: NodeCommand[];
};

/** A drag or a scrub: many positions, one step in the history. */
export type Gesture = {
  /**
   * Shows a new position. Node IDs are always those from the start of the gesture. A `set` or
   * `unset` replaces an earlier one of the same property, and any other command replaces those of
   * earlier calls. Values that arrive faster than the server answers are skipped.
   */
  update(
    command: EditCommand | EditCommand[],
    options?: {
      /**
       * Whoever follows `state` hears of this position only when the pointer rests. Until then
       * `drawnNow` and `overlayAt` have it.
       */
      quiet?: boolean;
    },
  ): void;
  /** The pointer moves and the position stays the same, so it does not rest. */
  touch(): void;
  /** Saves the last position. */
  commit(): Promise<EditResult>;
  /** Restores the content from before the gesture. */
  cancel(): Promise<void>;
  /** Whether the screen shows the last position. */
  shown(): boolean;
};

type Pending = {
  base: string;
  commands: NodeCommand[];
  /** The revision that contains the commands, and the event that announced it, once known. */
  result?: string;
  seq?: number;
  /** Where `result` is in `versions`. */
  place?: number;
  /** The versions that it was put on top of, and those of earlier positions of a drag. */
  before?: Set<string>;
  /** The classes that earlier positions of a drag added, by the layer. */
  passed?: Map<string, Set<string>>;
};
/** An edit that somebody confirmed. Without commands it is one that cannot be repeated. */
export type UnsentEdit = {
  base: string;
  commands: NodeCommand[];
  summary?: string;
  said: Said[];
  /** The layers of `base`, as far as `matchLayers` needs them. */
  layers?: Layer[];
};
type Drafts = {
  revisions: Set<string>;
  /** The position in the last one, which the server may not have answered yet. */
  asked?: readonly AnyCommand[];
};
/** A drag that was cancelled, as long as the screen may still get one of its drafts. */
type Cancelled = {
  base: string;
  /** What leads back from its drafts. */
  commands: NodeCommand[];
  drafts: Drafts;
  /** When the server had restored the source. */
  over?: number;
};
/** What the screen must not show, because a drag was cancelled. */
export type Dropped = {
  /** What was there before the drag. */
  base: string;
  /** Its drafts, as far as the server has told about them. */
  drafts: string[];
  /** Another draft of it can still come. */
  open: boolean;
};
type Shown = { revision: string; model: Model; diagnostics: Diagnostic[] };

/**
 * A position of a drag that is drawn already is sent after a pause of this length. The screen then
 * renders it exactly, which takes too long to do while the pointer moves.
 */
const REST_MS = 150;
/** A page that is slow gets its positions late, which is no rest. */
const SLOW_MS = 400;
/** The least time to wait for another position. */
const CHECK_MS = 50;
/** After this long it is a rest on any machine. */
const SURE_MS = 1000;
/** The screen gets every draft of a cancelled drag within this time. */
const LATE_MS = 3000;
/** How long an edit waits for the quick one of somebody else, and how often it asks. */
const HELD_MS = 1000;
const HELD_PAUSE_MS = 60;
const LEASE_MS = 60_000;
/** Why a delegated lease goes back to the session that had it before. */
const RETURNED: readonly string[] = [
  "task_ended",
  "released",
  "expired",
  "session_closed",
];
const MODEL_LIMIT = 30;
/** A page is only some edits behind. */
const ANSWERS = 20;
const interrupted = () =>
  new StudioError(
    "interrupted",
    "The edit server restarted during this edit. Try again.",
  );
const unanswered = () =>
  new StudioError(
    "interrupted",
    "The connection was lost during this edit, and the file has changed since. Check whether the change is there.",
  );
const changedOutside = new Set(["external_change", "deleted"]);
const conflict = () =>
  new StudioError(
    "revision_conflict",
    "Source changed. Review the latest version before editing.",
  );

/** The single commands, with those of batches in their place. */
const flatten = (command: EditCommand | EditCommand[]): NodeCommand[] =>
  [command]
    .flat()
    .flatMap((c) => (c.type === "batch" ? flatten(c.commands) : [c]));
const isProperty = (
  command: AnyCommand,
): command is Extract<NodeCommand, { type: "set" | "unset" }> =>
  command.type === "set" || command.type === "unset";
type ClassCommand = Extract<NodeCommand, { type: "class" }>;
const isClass = (command: AnyCommand): command is ClassCommand =>
  command.type === "class";
/** Whether doing it twice is the same as doing it once. */
export const isValue = (command: AnyCommand) =>
  isProperty(command) || isClass(command);
export const onlyValues = (commands: readonly AnyCommand[]) =>
  commands.length > 0 && commands.every(isValue);
/** What only the server can show, as a text to compare. */
const beyondDrawing = (commands: NodeCommand[]) =>
  JSON.stringify(
    commands.filter((c) =>
      isProperty(c) ? c.path : c.type !== "move" && !isClass(c),
    ),
  );
/** The classes of a layer, as far as they are a text. */
const classesIn = (layers: readonly Layer[] | undefined, id: string | null) =>
  splitClassList(
    String(
      layers
        ?.find((l) => l.id === id)
        ?.fields.find((f) => f.name === "className")?.value ?? "",
    ),
  );

/** The nodes with the same parent, in order. Layers are listed depth first. */
function siblings(layers: Layer[], id: string) {
  const index = layers.findIndex((l) => l.id === id);
  const { depth } = layers[index] ?? { depth: 0 };
  let first = index;
  while (first > 0 && layers[first - 1].depth >= depth) first--;
  const ids: string[] = [];
  for (let i = first; layers[i]?.depth >= depth; i++)
    if (layers[i].depth === depth) ids.push(layers[i].id);
  return ids;
}

function translated(
  command: NodeCommand,
  to: (id: string) => string | null,
): NodeCommand | null;
function translated(
  command: AnyCommand,
  to: (id: string) => string | null,
): AnyCommand | null;
function translated(
  command: AnyCommand,
  to: (id: string) => string | null,
): AnyCommand | null {
  // It is the same place in every version, and a command without one names its symbol.
  if (!("id" in command) || command.id === "root") return command;
  const id = to(command.id);
  if (id === null) return null;
  if (command.type === "move") {
    const target = to(command.to);
    return target === null ? null : { ...command, id, to: target };
  }
  if (
    (command.type === "wrap" || command.type === "extract") &&
    command.to !== undefined
  ) {
    const last = to(command.to);
    return last === null ? null : { ...command, id, to: last };
  }
  if (command.type === "reparent") {
    const parent = to(command.parent);
    return parent === null ? null : { ...command, id, parent };
  }
  return { ...command, id };
}

/**
 * The commands of an edit for a version that may have an earlier position of the same drag, whose
 * classes have to go. On the version before the drag they are not there.
 */
function redrawn(
  { commands, passed }: Pick<Pending, "commands" | "passed">,
  layers: readonly Layer[] | undefined,
): NodeCommand[] {
  if (!passed?.size) return commands;
  return commands.map((c) => {
    const names = isClass(c) && passed.get(c.id);
    if (!names) return c;
    const own = [...classesIn(layers, c.id), ...(c.add ?? [])];
    const old = [...names].filter((name) => !own.includes(name));
    return old.length ? { ...c, remove: [...(c.remove ?? []), ...old] } : c;
  });
}

/**
 * Whether what a command needs is still there after somebody else changed the file. Whoever made
 * it saw the earlier version, so what it replaces must not have changed: the attribute or the text
 * for a value, and otherwise its own node. An index only means something among the same children.
 */
function applies(command: AnyCommand, at: (id: string) => Match | null) {
  if (!("id" in command) || command.id === "root") return true;
  const node = at(command.id);
  if (!node) return false;
  switch (command.type) {
    case "set":
    case "unset":
      return !!node.changed && !node.changed.has(command.name);
    // The other classes can be others by now. See `joined`.
    case "class":
      return !!node.changed;
    case "unwrap":
    case "retag":
    case "expose":
      return node.same;
    case "insert":
    case "paste":
      return command.index === undefined ? node.same : node.placed;
    case "reparent": {
      const parent = at(command.parent);
      return (
        node.whole &&
        !!parent &&
        (command.index === undefined ? parent.same : parent.placed)
      );
    }
    case "move":
      return node.whole && !!at(command.to)?.same;
    case "wrap":
    case "extract":
      return (
        node.whole && (command.to === undefined || !!at(command.to)?.whole)
      );
    default:
      return node.whole;
  }
}

/**
 * The next state with everything that did not change taken from the one before, so that whoever
 * shows a part of it only looks at real changes. The same object if nothing did.
 */
function settle(before: EditState | undefined, next: EditState): EditState {
  if (!before) return next;
  const same = (key: keyof EditState) =>
    before[key] === next[key] ||
    // A model can be large, and its revision stands for it.
    (key === "model"
      ? before.model.revision === next.model.revision &&
        before.model.file === next.model.file &&
        before.model.layers === next.model.layers
      : typeof next[key] === "object" &&
        JSON.stringify(before[key]) === JSON.stringify(next[key]));
  const keys = Object.keys(next) as (keyof EditState)[];
  const changed = keys.filter((key) => !same(key));
  if (!changed.length) return before;
  return {
    ...before,
    ...Object.fromEntries(changed.map((key) => [key, next[key]])),
  };
}

/**
 * What this session had open when the page began, which is from before a reload. Anything newer
 * belongs to somebody on this page, such as a request that is on its way to an agent.
 */
const leftovers = new WeakMap<
  StudioClient,
  { epoch: string; tasks: Set<string>; tokens: Set<number> }
>();
function leftoversOf(client: StudioClient) {
  const known = leftovers.get(client);
  if (known) return known;
  const { epoch, tasks, leases } = client.state!;
  const left = {
    epoch,
    tasks: new Set(
      tasks.filter((t) => t.actor === client.session).map((t) => t.id),
    ),
    tokens: new Set(
      Object.values(leases)
        .filter((lease) => lease?.owner === client.session)
        .map((lease) => lease!.token),
    ),
  };
  leftovers.set(client, left);
  return left;
}

/** Edits one document the way a user interface does. */
export class EditSession {
  private state!: EditState;
  private subscribers = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private links = new Links();
  /** The last saved version without syntax errors, to see what somebody else changed in it. */
  private lastSaved: { revision: string; model: Model } | undefined;
  /** Revisions this client went back from: positions of a drag, and edits it has undone. */
  private left = new Set<string>();
  private models = new Map<string, Shown>();
  private fetching = false;
  /** Requests whose answers contain a model. */
  private answers = 0;
  private patience: ReturnType<typeof setTimeout> | undefined;
  private pending: Pending[] = [];
  /** The latest edits of this client that were answered, for a page that does not have them yet. */
  private answered: Pending[] = [];
  /** The edits that somebody confirmed and that are not saved, and whether the server was away. */
  private confirmed = new Map<
    Pending,
    { summary?: string; late: boolean; saved?: boolean; said?: Said[] }
  >();
  private missed: Missed = { saved: 0, edits: [] };
  private cancelled: Cancelled[] = [];
  /** The revision on the screen, if whoever renders it tells. */
  private rendered: string | undefined;
  /**
   * The working content over time. A revision is a hash of the content, so it says nothing about
   * order: going back to an earlier value gives an earlier revision again.
   */
  private versions: string[] = [];
  /** Where the screen is in `versions`. */
  private reachedVersion = 0;
  /** The version of a finished draft of an agent that the current drag started from. */
  private amending: string | undefined;
  private grants: LeaseGrant[] = [];
  private renewal: ReturnType<typeof setInterval> | undefined;
  private locked = false;
  /** Ends when a server that restarted has the document again. */
  private opening: Promise<void> | undefined;
  private conflict: Problem | null = null;
  private error: Problem | null = null;
  private refusals = new Refusals();
  private stop: () => void;

  /** Opens a document by its path in the workspace. */
  static async open(client: StudioClient, path: string) {
    await client.connect();
    const { document, seq } = await client.call("document.open", { path });
    await client.reached(seq);
    const session = new EditSession(client, document.id, path);
    session.models.set(document.revision, {
      revision: document.revision,
      model: modelOf(document.model, document.source),
      diagnostics: [],
    });
    session.state = session.derive(session.models.get(document.revision)!);
    session.followSaved();
    await session.abandon();
    session.sync();
    return session;
  }

  /** Says in the history what commands do that come without a summary. */
  describe: (
    commands: readonly NodeCommand[],
    layers?: readonly Layer[],
  ) => string = changeOf;
  /** Tells what commands do one by one, to somebody who has to do it again. */
  itemize: (
    commands: readonly NodeCommand[],
    layers?: readonly Layer[],
  ) => Said[] = (commands, layers) => [{ what: changeOf(commands, layers) }];
  /** Whether two lists of classes have something to say about the same look. */
  clash: (one: readonly string[], other: readonly string[]) => boolean = () =>
    false;
  /**
   * The model of a version that only the screen has shown. The next save can come before this client
   * has asked the edit server for it, which only has the newest one.
   */
  seen: (revision: string) => Model | undefined = () => undefined;

  private sheets = new Set<string>();
  /** The run of the edit server that knows them. */
  private followed: string | undefined;

  private constructor(
    readonly client: StudioClient,
    readonly document: string,
    private path: string,
  ) {
    this.stop = client.listen((message) => {
      if (message.type === "status" && message.status !== "ready")
        // The answer to one that is saved can be here before the event.
        for (const edit of this.confirmed.values()) edit.late ||= !edit.saved;
      this.heard(message);
    });
  }

  /** The current state. A change makes a new object, so it suits `useSyncExternalStore`. */
  getState = () => this.state;

  subscribe = (listener: () => void) => {
    this.subscribers.add(listener);
    return () => void this.subscribers.delete(listener);
  };

  set(
    id: string,
    name: string,
    value: string | number | boolean,
    options?: EditOptions,
  ) {
    return this.apply({ type: "set", id, name, value }, options);
  }

  /** Returns a property to its default. */
  unset(id: string, name: string, options?: EditOptions) {
    return this.apply({ type: "unset", id, name }, options);
  }

  /** `index` counts the JSX elements directly inside the container. Default: at the end. */
  insert(
    id: string,
    name: string,
    { index, ...options }: EditOptions & { index?: number } = {},
  ) {
    return this.apply({ type: "insert", id, name, index }, options);
  }

  reparent(
    id: string,
    parent: string,
    { index, ...options }: EditOptions & { index?: number } = {},
  ) {
    return this.apply({ type: "reparent", id, parent, index }, options);
  }

  /** Puts a new container around a node, or around it and its siblings up to `to`. */
  wrap(
    id: string,
    name: string,
    { to, ...options }: EditOptions & { to?: string } = {},
  ) {
    return this.apply({ type: "wrap", id, name, to }, options);
  }

  /** Removes a container and keeps what is inside. */
  unwrap(id: string, options?: EditOptions) {
    return this.apply({ type: "unwrap", id }, options);
  }

  /** Turns a container into another one, with the properties both of them have. */
  retag(id: string, name: string, options?: EditOptions) {
    return this.apply({ type: "retag", id, name }, options);
  }

  /** Inserts JSX of catalog components with literal properties. */
  paste(
    id: string,
    source: string,
    { index, ...options }: EditOptions & { index?: number } = {},
  ) {
    return this.apply({ type: "paste", id, source, index }, options);
  }

  duplicate(id: string, options?: EditOptions) {
    return this.apply({ type: "duplicate", id }, options);
  }

  remove(id: string, options?: EditOptions) {
    return this.apply({ type: "remove", id }, options);
  }

  move(id: string, to: string, options?: EditOptions) {
    return this.apply({ type: "move", id, to }, options);
  }

  /**
   * Saves one or more commands as one step in the history. Edits run one after another. If an
   * earlier edit of this client renumbered the nodes, the IDs are translated. If somebody else
   * changed the file since, the edit still applies as long as what it replaces is what it was.
   */
  async apply(command: EditCommand | EditCommand[], options?: EditOptions) {
    const gesture = this.gesture(options);
    gesture.update(command);
    return gesture.commit();
  }

  /**
   * Saves commands that write code as one step in the history, with design commands among them.
   * Nothing is shown ahead, because only the edit server knows what becomes of them.
   */
  async applyCode(
    commands: readonly AnyCommand[],
    options: EditOptions,
  ): Promise<EditResult> {
    const { at = this.state.revision, summary, extend, create } = options;
    const { free, beside } = options;
    this.begin(commands, at);
    const pending: Pending = { base: at, commands: [] };
    const work = this.enqueue(
      async () => {
        const done = await this.runWhole(commands, pending, {
          summary,
          extend,
          create,
          free,
          beside,
        });
        if (!done) throw interrupted();
        return done;
      },
      () => ({
        ...this.refusal(pending, commands, summary),
        again: () => this.applyCode(commands, { ...options, at }),
      }),
    );
    return this.confirm(pending, summary, work);
  }

  /** Remembers an edit until it is saved or refused. */
  private async confirm<T>(
    pending: Pending,
    summary: string | undefined,
    work: Promise<T>,
    said?: Said[],
  ) {
    const edit = {
      summary,
      said,
      saved: false,
      late: !!said || this.client.status !== "ready",
    };
    this.confirmed.set(pending, edit);
    if (edit.late) this.notify();
    try {
      const done = await work;
      if (edit.late) this.missed.saved++;
      return done;
    } catch (e) {
      if (edit.late) {
        this.miss(this.unsentOf(pending, edit), e as Error);
        this.refusals.forget(pending);
      }
      throw e;
    } finally {
      this.confirmed.delete(pending);
      const waits = [...this.confirmed.values()].some((e) => e.late);
      if (!waits && !this.missed.edits.length) this.missed.saved = 0;
      this.notify();
    }
  }
  private unsentOf(
    { base, commands }: Pending,
    { summary, said }: { summary?: string; said?: Said[] },
  ): UnsentEdit {
    const layers = this.modelOf(base)?.layers;
    summary ??= commands.length ? this.describe(commands, layers) : undefined;
    said ??= onlyValues(commands)
      ? this.itemize(commands, layers)
      : [{ what: summary ?? "A change" }];
    return { base, commands, summary, said };
  }
  /** The server has answered that it saved this. Doing it again could undo what came after. */
  private isSaved(pending: Pending) {
    const edit = this.confirmed.get(pending);
    if (edit) edit.saved = true;
  }
  /** The confirmed edits that wait because the server was away. */
  unsent(): UnsentEdit[] {
    return [...this.confirmed]
      .filter(([, { late, saved }]) => late && !saved)
      .map(([pending, edit]) => this.unsentOf(pending, edit));
  }

  /**
   * An edit that waits, for the page after this one, which only knows the versions of its own
   * time. Values are carried on to the latest version that this page knows.
   */
  carry(edit: UnsentEdit): UnsentEdit {
    const slim = (model: Model | undefined) =>
      model?.layers.map(
        ({ id, name, depth, opening, fields }) =>
          ({
            ...{ id, name, depth, opening },
            fields: fields.filter((f) => f.name === "content"),
          }) as Layer,
      );
    const { base, commands } = edit;
    const layers = edit.layers ?? slim(this.modelOf(base));
    const to = this.client.state?.documents[this.document]?.revision;
    const model = to && this.modelOf(to);
    if (!model || to === base || !onlyValues(commands))
      return { ...edit, layers };
    const own = this.way(base, to);
    const others = own ? undefined : this.links.trace(base, to);
    const moved =
      (own || (others && commands.every((c) => applies(c, others)))) &&
      commands.map((c) => translated(c, own ?? ((id) => others!(id)!.to)));
    if (!moved || moved.includes(null)) return { ...edit, layers };
    return {
      ...edit,
      base: to,
      commands: moved as NodeCommand[],
      layers: slim(model),
    };
  }

  /** Learns how the saved version came from one that only an earlier page knew. */
  async adopt(base: string, layers: readonly Layer[] | undefined) {
    const { revision, model } = this.lastSaved ?? {};
    if (!model || !revision || base === revision || this.way(base, revision))
      return;
    if (await this.onlyOwnValues(base, revision).catch(() => false))
      this.links.add(
        base,
        revision,
        model.layers.map(({ id }) => ({ from: id, to: id })),
      );
    else if (layers)
      this.links.jump(base, revision, matchLayers(layers, model.layers));
  }

  /** Tells that an edit that waited is not saved. */
  miss({ said }: Pick<UnsentEdit, "said">, { message, ...rest }: Error) {
    const { code } = rest as { code?: string };
    const reason = code === "revision_conflict" ? undefined : message;
    this.missed.edits.push({ said, ...(reason && { reason }) });
    this.notify();
  }
  /** Like `missed` in the state, also as long as all of them could be saved. */
  missedSoFar = () => this.missed;
  /** Goes on with what an earlier page had to tell. */
  recall({ saved, edits }: Missed) {
    this.missed = {
      saved: this.missed.saved + saved,
      edits: [...edits, ...this.missed.edits],
    };
    this.notify();
  }
  /** Somebody has read what was not saved. */
  forgetMissed() {
    this.missed = { saved: 0, edits: [] };
    this.notify();
  }

  /**
   * Whether nothing but values that this session set lead from one saved revision to another. The
   * nodes then have the same names in both.
   */
  async onlyOwnValues(from: string, to: string) {
    const { client, document } = this;
    let at = to;
    for (const step of [...client.state!.history.entries].reverse()) {
      if (at === from) break;
      const about = step.documents.some((d) => d.document === document);
      if (step.undone || !about) continue;
      if (step.actor !== client.session) return false;
      const { entry } = await client.call("history.read", { entry: step.id });
      const { before, after } =
        entry.files.find((f) => f.document === document)?.revisions ?? {};
      const values = entry.commands.every((c) => isValue(c as AnyCommand));
      if (after !== at || !before || !values) return false;
      at = before;
    }
    return at === from;
  }

  /** Whether one step of this session with just these values leads from one revision to another. */
  private async isLastStep(
    commands: readonly AnyCommand[],
    from: string,
    to: string,
  ) {
    const { client, document } = this;
    const step = client
      .state!.history.entries.filter((e) =>
        e.documents.some((d) => d.document === document),
      )
      .at(-1);
    if (!step || !(await this.onlyOwnValues(from, to))) return false;
    const { entry } = await client.call("history.read", { entry: step.id });
    const [file] = entry.files;
    const said = (all: readonly object[]) =>
      JSON.stringify(
        all.map((c) => {
          const { type, id, name, path, value, add, remove } = c as Record<
            string,
            unknown
          >;
          return [type, id, name, path ?? [], value, add ?? [], remove ?? []];
        }),
      );
    return (
      file.revisions.before === from && said(entry.commands) === said(commands)
    );
  }

  /** Starts a drag or a scrub. The server hears of it with the first `update`. */
  gesture({
    at,
    summary,
    extend,
    free,
    drawn,
    waited,
  }: GestureOptions = {}): Gesture {
    const base = at ?? this.state.revision;
    const pending: Pending = { base, commands: [] };
    let commands = new Map<string, NodeCommand>();
    let dirty = false;
    let moved = 0;
    /** The pointer rested for long enough, and nothing kept the page from hearing of it. */
    let calm = false;
    /** How long that is. */
    let rest = REST_MS;
    /** What the last position that the server got had beyond what the page draws. */
    let sent = "[]";
    let told = true;
    const drafts: Drafts = { revisions: new Set() };
    let ending: "commit" | "cancel" | undefined;
    let wake = () => {};
    let work: Promise<EditResult> | undefined;

    const tell = () => {
      if (told) return;
      told = true;
      this.notify();
    };
    const touch = () => {
      const now = performance.now();
      if (now - moved < SLOW_MS) {
        const usual = Math.min(3 * (now - moved), SLOW_MS);
        rest = Math.max(REST_MS, (3 * rest + usual) / 4);
      }
      moved = now;
      calm = false;
    };
    const update: Gesture["update"] = (command, { quiet = false } = {}) => {
      if (ending) return;
      const given = flatten(command);
      if (!given.every(isValue))
        commands = new Map([...commands].filter(([, c]) => isValue(c)));
      // The classes of a position are about the list from before the drag, like the position.
      const passed = (pending.passed ??= new Map<string, Set<string>>());
      for (const { id } of given.filter(isClass))
        for (const [key, c] of commands)
          if (isClass(c) && c.id === id) {
            const names = passed.get(id) ?? new Set();
            passed.set(id, new Set([...names, ...(c.add ?? [])]));
            commands.delete(key);
          }
      given.forEach((next, index) => {
        const key = isProperty(next)
          ? [next.id, next.name, ...(next.path ?? [])].join(" ")
          : `${isClass(next) ? "class" : ""}#${index}`;
        // The latest command goes last, also when it replaces one.
        commands.delete(key);
        commands.set(key, next);
      });
      dirty = true;
      touch();
      pending.commands = [...commands.values()];
      pending.result = undefined;
      // The screen may have caught up with the position before this one.
      if (!this.pending.includes(pending)) this.pending.push(pending);
      if (!work) {
        this.begin(pending.commands, base);
        work = this.enqueue(
          () => this.perform(gesture),
          () => ({
            ...this.refusal(pending, pending.commands, summary),
            dragged: !ending,
            again: () =>
              this.apply(pending.commands as NodeCommand[], {
                at: base,
                summary,
                extend,
                free,
              }),
          }),
        );
        // `commit` and `cancel` tell the caller. The state tells everyone else.
        work.catch(() => {
          ending ??= "cancel";
        });
      }
      told = false;
      if (!quiet || beyondDrawing(pending.commands) !== sent) tell();
      wake();
    };
    /** How long to hold back the latest position. */
    const hold = () => {
      if (!drawn || ending || beyondDrawing(pending.commands) !== sent)
        return 0;
      const rested = performance.now() - moved;
      if (calm || rested > SURE_MS) return 0;
      return Math.max(CHECK_MS, rest - rested);
    };
    const gesture = {
      pending,
      summary,
      extend,
      free,
      drawn,
      drafts,
      /** Whether these commands are the last ones. */
      ends: () => ending === "commit" && !dirty,
      /** The commands to send, or how the gesture ended. */
      next: async (failed: () => StudioError | undefined) => {
        for (;;) {
          const error = failed();
          if (error) throw error;
          if (ending === "cancel") return "cancel" as const;
          const wait = dirty ? hold() : Infinity;
          if (wait <= 0) {
            dirty = false;
            sent = beyondDrawing(pending.commands);
            tell();
            return pending.commands;
          }
          if (!dirty && ending) return ending;
          await new Promise<void>((resolve) => {
            const due = performance.now() + wait;
            const timer = dirty
              ? setTimeout(() => {
                  // If the page was busy, the next position may be waiting behind this.
                  const now = performance.now();
                  calm = now - due < CHECK_MS / 2 && now - moved >= wait;
                  resolve();
                }, wait)
              : undefined;
            wake = this.interrupt = () => {
              clearTimeout(timer);
              resolve();
            };
          });
        }
      },
    };
    const end = (how: "commit" | "cancel") => {
      ending ??= how;
      if (how === "commit") tell();
      wake();
    };
    return {
      update,
      touch,
      shown: () => !dirty && !this.pending.includes(pending),
      commit: async () => {
        end("commit");
        if (!work) return { revision: base, nodes: [] };
        return this.confirm(pending, summary, work, waited);
      },
      cancel: async () => {
        end("cancel");
        const back: Cancelled | undefined = work && {
          base,
          commands: this.undoing(pending),
          drafts,
        };
        if (back) this.cancelled.push(back);
        this.drop(pending);
        await work?.catch(() => {});
        if (back) back.over = performance.now();
      },
    };
  }

  /**
   * Takes back the latest step of this session in this document, after the edits that are still
   * being saved, or a certain one with all its files. Without one, nothing, and the result has no
   * `entry`. `force` does what was refused because somebody else changed the same nodes since.
   */
  undo(entry?: HistoryEntry, agreed: Agreed = {}) {
    return this.travel("undo", entry, agreed);
  }

  redo(entry?: HistoryEntry, agreed: Agreed = {}) {
    return this.travel("redo", entry, agreed);
  }

  /**
   * What a node of one revision is called in another, or null if it is gone or that is unknown.
   * See `connects`.
   */
  resolve(id: string, from: string, to = this.state.revision) {
    return this.links.between(from, to)?.(id) ?? null;
  }

  /** The same for many nodes, or nothing if no way between the two is known. */
  resolver(from: string, to: string) {
    return this.links.between(from, to);
  }

  /** Whether edits of this client lead from one revision to the other, in either direction. */
  connects(from: string, to = this.state.revision) {
    return this.links.between(from, to) !== undefined;
  }

  /** Like `resolve`, but also through changes that somebody else made. */
  trace(id: string, from: string, to = this.state.revision) {
    return this.links.trace(from, to, true)?.(id) ?? null;
  }

  /** Asks for the layers again, whose properties can be others since the catalog changed. */
  async reload() {
    const { document } = this;
    const shown = await this.client.call("document.preview", { document });
    this.models.clear();
    this.remember(shown);
    this.lastSaved = undefined;
    this.sync();
  }

  /** The layers of a recent revision without syntax errors. */
  modelOf(revision: string) {
    const known = this.models.get(revision);
    if (!known) return this.seen(revision);
    return known.diagnostics.length ? undefined : known.model;
  }

  /**
   * What `state.overlay` will be once the screen shows this revision. Whoever renders the screen
   * elsewhere can have it in advance. With its `model`, a move of a drag that was just cancelled
   * can be taken back before the server has told about that version.
   */
  overlayAt(revision: string, model?: Model) {
    const place = this.versions.indexOf(revision, this.reachedVersion);
    const ahead = this.pending.filter(
      ({ result, place: own }) =>
        !result || (result !== revision && place < own!),
    );
    return [...this.drawBack(revision, model), ...this.draw(ahead, revision)];
  }

  /** `state.overlay` with the positions of a drag that `state` does not have yet. */
  drawnNow(shown = this.rendered ?? this.state.revision) {
    return [
      ...this.drawBack(shown, this.state?.model),
      ...this.draw(this.pending, shown),
    ];
  }

  private lastAhead = { revision: "", text: "", commands: [] as NodeCommand[] };
  /**
   * The values that this client set and a version does not have yet, whatever the screen shows and
   * the events have told. An edit that begins at an older version goes on from these.
   */
  ahead(revision: string): readonly NodeCommand[] {
    const all = [...new Set([...this.answered, ...this.pending])];
    const has = all.map((p) => p.result).lastIndexOf(revision);
    // The first one that was made for this version or that the edit server put on top of it.
    const next = all.findIndex(
      (p) => p.base === revision || p.before?.has(revision),
    );
    const missing =
      has >= 0
        ? all.slice(has + 1)
        : all.filter((p, i) => !p.result || (next >= 0 && i >= next));
    const commands = missing.flatMap((pending) => {
      const own = this.links.between(pending.base, revision);
      const others = own ? undefined : this.links.trace(pending.base, revision);
      return redrawn(pending, this.modelOf(pending.base)?.layers)
        .filter(isValue)
        .flatMap(
          (c) =>
            translated(c, (id) =>
              own ? own(id) : (others?.(id)?.to ?? null),
            ) ?? [],
        );
    });
    // Whoever shows it only looks at real changes.
    const text = JSON.stringify(commands);
    const last = this.lastAhead;
    if (last.revision !== revision || last.text !== text)
      this.lastAhead = { revision, text, commands };
    return this.lastAhead.commands;
  }

  layer(id: string): Layer | undefined {
    return this.state.model.layers.find((l) => l.id === id);
  }

  /** Keeps the editing lease between edits, so that nobody else can edit until `unlock`. */
  lock() {
    this.locked = true;
    return this.enqueue(() => this.acquire()).catch((e) => {
      this.locked = false;
      throw e;
    });
  }

  unlock() {
    this.locked = false;
    return this.enqueue(async () => {});
  }

  /** Compares the document with the disk now, instead of waiting for the server to notice. */
  async refresh() {
    const { client, document } = this;
    const { seq } = await client.call("document.read", { document });
    await client.reached(seq);
  }

  /** Somebody has read what `state` says about a problem. */
  dismiss() {
    // The edits that were not made come after what is in front of them.
    if (this.conflict || this.error) this.conflict = this.error = null;
    else this.refusals.clear();
    this.notify();
  }
  /** Whether there is a problem that is not about an edit. It is over once the file has changed. */
  get isPassing() {
    return !!(this.conflict || this.error);
  }
  /** The last event that the refusal of that may be about. */
  private reason: { epoch?: string; seq: number } = { seq: 0 };
  /** Whether what it is about has arrived here. The events can be later than the refusal. */
  get knowsWhy() {
    const { epoch, seq = 0 } = this.client.state ?? {};
    return epoch !== this.reason.epoch || seq >= this.reason.seq;
  }
  /** Ends once it has. */
  hearsWhy() {
    return this.client.reached(this.reason.seq);
  }
  /** How many edits were refused so far, for `takeRefusals`. */
  get refusalMark() {
    return this.refusals.mark;
  }
  /** Takes back the refusals since then, for whoever tells about them in another way. */
  takeRefusals(mark: number) {
    this.conflict = this.error = null;
    const found = this.refusals.since(mark);
    this.notify();
    return found;
  }
  /** Whether the last one was a drag that somebody still holds. */
  get dragRefused() {
    return !!this.refusals.last?.dragged;
  }

  /** An edit starts. What it does again needs no notice any more. */
  private begin(commands: readonly AnyCommand[], at: string, sheet?: string) {
    this.conflict = this.error = null;
    const way = (base: string, id: string) => {
      if (base === at) return id;
      const [before, now] = [this.modelOf(base), this.modelOf(at)];
      const own = this.links.between(base, at);
      if (own) return own(id);
      const others =
        this.links.trace(base, at, true) ??
        (before && now
          ? (id: string) => matchLayers(before.layers, now.layers).get(id)
          : undefined);
      return others?.(id)?.to ?? null;
    };
    this.refusals.again(commands, this.clash, way, sheet);
  }
  private refusal(
    edit: Pending,
    commands: readonly AnyCommand[],
    summary = commands.length
      ? this.nameOf(commands as readonly NodeCommand[], edit)
      : undefined,
  ) {
    const { base } = edit;
    return { edit, base, commands, said: summary, dragged: false };
  }

  /** Tells that the screen shows this revision without an error. */
  renderSucceeded(revision: string) {
    this.rendered = revision;
    const next = this.versions.indexOf(revision, this.reachedVersion);
    // The screen can be ahead of the events.
    this.reachedVersion = next < 0 ? this.arrive(revision) : next;
    this.prune();
    this.notify();
    // An agent can wait to hear that its draft runs, of which this page may not know yet.
    void this.report(revision, []);
  }

  /** Tells everyone that this revision throws. The screen should keep showing the last good one. */
  renderFailed(revision: string, error: unknown, line?: number) {
    const message = error instanceof Error ? error.message : String(error);
    void this.report(revision, [
      { message: message.slice(0, 1000) || "Error", ...(line && { line }) },
    ]);
  }

  /** Ends when every edit so far is saved or refused. */
  async settled() {
    await this.queue;
  }

  /** Stops following the document. The client stays connected. */
  close() {
    this.stop();
    this.subscribers.clear();
    this.locked = false;
    return this.enqueue(async () => {});
  }

  /** Ends the wait of the running gesture, so that it looks at the state again. */
  private interrupt = () => {};

  private async report(revision: string, diagnostics: Diagnostic[]) {
    const { document } = this;
    // The document may have moved on, and then nobody needs to know.
    await this.client
      .call("preview.report", {
        document,
        revision,
        stage: "render",
        diagnostics,
      })
      .catch(() => {});
  }

  private async enqueue<T>(
    run: () => Promise<T>,
    /** The edit that this is. */
    edit?: () => Omit<Refusal, "problem" | "outside">,
  ): Promise<T> {
    this.waiting++;
    const result = this.queue.then(async () => {
      try {
        return await run();
      } catch (e) {
        this.fail(e, edit?.());
        throw e;
      } finally {
        this.waiting--;
        if (!this.waiting && !this.locked) await this.release();
        this.notify();
      }
    });
    this.queue = result.catch(() => {});
    return result;
  }

  /** The edit server does not know that somebody has the file in front of them. */
  private explain(code: string, message: string) {
    const path = this.client.state?.documents[this.document]?.path;
    return code === "document_missing" && path && this.state?.deleted
      ? `${path.split("/").at(-1)} is no longer there.`
      : message;
  }

  /**
   * Replaces the read-only files that edits were refused for, and makes those edits. From now on
   * this session does not hear of that again for these files.
   */
  async overwrite() {
    const travel = this.error?.overwrites ? this.travelAgain : undefined;
    const edits = this.refusals.takeOverwrites();
    const files = edits.map((edit) => edit.overwrites!);
    if (travel) files.push(this.error!.overwrites!);
    this.conflict = this.error = null;
    this.notify();
    try {
      for (const document of new Set(files))
        await this.client.call("document.overwrite", { document });
    } catch (e) {
      // Nothing was made yet, so it is all still there to try.
      for (const edit of edits) this.refusals.add(edit);
      if (!edits.length) this.fail(e);
      this.notify();
      return;
    }
    // Why one fails now is in the state, as for any other edit.
    for (const { again } of edits) await again!().catch(() => {});
    await travel?.().catch(() => {});
  }
  /** The last undo or redo. */
  private travelAgain: (() => Promise<unknown>) | undefined;

  private fail(e: unknown, edit?: Omit<Refusal, "problem" | "outside">) {
    const { code, message, details } =
      e instanceof StudioError
        ? e
        : new StudioError("failed", e instanceof Error ? e.message : String(e));
    const outside =
      code === "revision_conflict" ||
      (code === "task_closed" && changedOutside.has(String(details.reason)));
    this.reason = {
      epoch: this.client.state?.epoch,
      seq: (e instanceof StudioError && e.seq) || 0,
    };
    const { force, entry, op, created, fits } = details;
    const overwrites =
      code === "read_only" && details.overwrite
        ? String(details.document)
        : undefined;
    const anyway =
      code === "history_conflict" && force
        ? {
            op: op as "undo" | "redo",
            entry: String(entry),
            changed: (details.changed ?? undefined) as Agreed["changed"],
          }
        : undefined;
    const changed =
      code === "history_conflict" && typeof created === "string"
        ? { entry: String(entry), path: created, fits: !!fits }
        : undefined;
    if (edit) {
      const problem = {
        code,
        message: outside ? conflict().message : this.explain(code, message),
        ...(overwrites && { overwrites }),
      };
      this.refusals.add({ ...edit, problem, outside, overwrites });
    } else if (outside) this.conflict = { code, message: conflict().message };
    else
      this.error = {
        ...{ code, message: this.explain(code, message) },
        ...(overwrites && { overwrites }),
        ...(anyway && { anyway }),
        ...(changed && { changed }),
      };
  }

  private async perform(gesture: {
    pending: Pending;
    summary?: string;
    extend?: string;
    free?: () => Promise<void>;
    drawn?: boolean;
    drafts?: Drafts;
    ends(): boolean;
    next(
      failed: () => StudioError | undefined,
    ): Promise<NodeCommand[] | "commit" | "cancel">;
  }): Promise<EditResult> {
    const { client, document } = this;
    const { pending } = gesture;
    let task: Task | undefined;
    let draft: { task: Task; revision: string; name: string } | undefined;
    let epoch = client.state?.epoch;
    const lost = () => {
      const open = task ?? draft?.task;
      if (!open) return undefined;
      // The IDs of an earlier server run may have been given out again.
      const server = client.state;
      const known =
        server?.epoch === epoch && server?.tasks.find((t) => t.id === open.id);
      if (!known) return interrupted();
      if (isActive(known)) return undefined;
      const { reason } = known;
      return changedOutside.has(reason ?? "")
        ? conflict()
        : new StudioError("task_closed", "This edit was ended.", { reason });
    };
    let file: DraftFile | undefined;
    let step = 0;
    let base = pending.base;
    try {
      // Nobody else may change the file from now on, also if the pointer never rests.
      // The agent keeps its finished draft, and only this person can go on with that.
      if (gesture.drawn && !this.reviewed()) await this.acquire();
      for (;;) {
        const next = await gesture.next(lost);
        if (next === "cancel") {
          if (draft) {
            const { seq } = await client.call("task.amend.undo", {
              task: draft.task.id,
              gesture: draft.name,
            });
            await client.reached(seq);
          }
          if (task) {
            const { seq } = await client.call("task.rollback", {
              task: task.id,
            });
            // The next edit starts from the restored source and not from this one.
            await client.reached(seq);
          }
          return { revision: base, nodes: [] };
        }
        if (next === "commit") break;
        if (!task && gesture.ends()) {
          const done = await this.runWhole(next, pending, gesture);
          if (done) return done;
        }
        const open = task ? undefined : this.reviewed();
        if (open && !draft) {
          draft = { ...open, name: crypto.randomUUID() };
          this.amending = open.revision;
        }
        if (draft) {
          const edits = await this.edits(next, pending.base, draft.revision);
          const before = this.versions.length;
          if (gesture.drafts) gesture.drafts.asked = next;
          const applied = await this.awaiting(
            client.call("task.amend", {
              task: draft.task.id,
              summary: gesture.summary ?? this.nameOf(next, pending),
              edits,
              gesture: draft.name,
            }),
          );
          file = applied.files[0];
          this.meant(file.revision);
          gesture.drafts?.revisions.add(file.revision);
          this.leave(file.revision);
          await this.take(applied, draft.revision, pending, next, before);
          continue;
        }
        if (!task) {
          const leases = await this.acquire();
          const saved = client.state!.documents[document].revision;
          // Tells right away if it cannot be done.
          await this.edits(next, base, saved);
          const begun = await client.call("task.begin", {
            summary: gesture.summary ?? this.nameOf(next, pending),
            targets: [{ document }],
            operations: OPERATIONS,
            leases,
          });
          await client.reached(begun.seq);
          task = begun.task;
          epoch = client.state?.epoch;
          base = saved;
        }
        const edits = await this.edits(next, pending.base, base);
        const before = this.versions.length;
        if (gesture.drafts) gesture.drafts.asked = next;
        const applied = await this.awaiting(
          client.call("task.batch", { task: task.id, edits, fromBase: true }),
        );
        file = applied.files[0];
        step = applied.task.step;
        this.meant(file.revision);
        gesture.drafts?.revisions.add(file.revision);
        this.leave(file.revision);
        await this.take(applied, base, pending, next, before);
      }
      if (draft && file) {
        this.left.delete(file.revision);
        return { revision: file.revision, nodes: file.nodes };
      }
      if (!task || !file) return { revision: base, nodes: [] };
      const done = await client.call("task.commit", {
        task: task.id,
        step,
        // The answers above are on the screen.
        shown: true,
      });
      this.isSaved(pending);
      this.left.delete(file.revision);
      await client.reached(done.seq);
      return { revision: file.revision, nodes: file.nodes };
    } catch (e) {
      const cause = lost();
      if (draft && !cause)
        await client
          .call("task.amend.undo", { task: draft.task.id, gesture: draft.name })
          .then(({ seq }) => client.reached(seq))
          .catch(() => {});
      if (task && !cause)
        await client
          .call("task.rollback", { task: task.id })
          .then(({ seq }) => client.reached(seq))
          .catch(() => {});
      this.drop(pending);
      const { code } = e as StudioError;
      throw (
        cause ??
        (code === "task_not_found" || code === "session_invalid"
          ? interrupted()
          : e)
      );
    } finally {
      this.amending = undefined;
    }
  }

  /** A finished draft of an agent on this document that this person can go on with. */
  private reviewed() {
    const { client, document } = this;
    const current = client.state && working(client.state, document);
    const { task, revision } = current ?? {};
    return task && revision && isAmendable(task, client.session)
      ? { task, revision }
      : undefined;
  }

  private nameOf(commands: readonly NodeCommand[], { base }: Pending) {
    return this.describe(commands, this.modelOf(base)?.layers);
  }

  /** Resolves when the client is connected again, and the server has the document. */
  private async connection() {
    const { client } = this;
    if (client.status === "connecting")
      await new Promise<void>((resolve) => {
        const stop = client.listen(() => {
          if (client.status === "connecting") return;
          stop();
          resolve();
        });
      });
    if (client.status === "closed")
      throw new StudioError("closed", "The client was closed.");
    await this.opening;
  }

  /** The commands of an edit made for one version, for the saved content. */
  private async edits(
    commands: readonly AnyCommand[],
    from: string,
    base: string,
  ) {
    const own = this.way(from, base);
    const others = own ? undefined : await this.outside(from, base);
    const names = (id: string) => (own ? own(id) : (others?.(id)?.to ?? null));
    return commands.flatMap((command) => {
      if (others && !applies(command, others)) throw conflict();
      const now =
        others && isClass(command)
          ? this.joined(command, from, base, names)
          : command;
      const edit = translated(now, names);
      if (edit) return [{ document: this.document, revision: base, ...edit }];
      // An earlier edit of this client removed it already.
      if (command.type === "remove") return [];
      throw new StudioError(
        "edit_rejected",
        "This component no longer exists.",
      );
    });
  }

  /**
   * What a change of classes means after somebody else changed the same list. Both changes stay,
   * unless they are about the same class or the same look.
   */
  private joined(
    command: ClassCommand,
    from: string,
    base: string,
    names: (id: string) => string | null,
  ): ClassCommand {
    const before = this.modelOf(from)?.layers;
    if (!before) return command;
    const was = classesIn(before, command.id);
    const now = classesIn(this.modelOf(base)?.layers, names(command.id));
    const { add = [], remove = [] } = command;
    const isGone = (name: string) => was.includes(name) && !now.includes(name);
    // One that only tells where the others go does not come back.
    const isPlace = (name: string) =>
      add.includes(name) && remove.includes(name);
    const next = {
      ...command,
      add: add.filter((name) => !(isPlace(name) && isGone(name))),
      remove: remove.filter((name) => !(isPlace(name) && isGone(name))),
    };
    const fresh = now.filter((name) => !was.includes(name));
    const adds = next.add.filter((name) => !now.includes(name));
    if (adds.length && (next.remove.some(isGone) || this.clash(adds, fresh)))
      throw conflict();
    return next;
  }

  /**
   * Whether the saved content has these values already, because the answer to an earlier try got
   * lost. The file can have changed again since.
   */
  private holds(
    commands: readonly AnyCommand[],
    from: string,
    to: string | undefined,
  ) {
    const now = to && this.modelOf(to)?.layers;
    const way = to && (this.way(from, to) ?? this.links.trace(from, to));
    if (!now || !way || !onlyValues(commands)) return false;
    const toNow = (given: string) => {
      const found = way(given);
      return typeof found === "string"
        ? { to: found, placed: true }
        : (found ?? { to: null, placed: false });
    };
    const hasClasses = ({ id, add = [], remove = [] }: ClassCommand) => {
      const { to, placed } = toNow(id);
      const names = classesIn(now, to);
      return (
        placed &&
        add.every((name) => names.includes(name)) &&
        !remove.some((name) => names.includes(name) && !add.includes(name))
      );
    };
    if (!commands.filter(isClass).every(hasClasses)) return false;
    return commands.filter(isProperty).every((c) => {
      const { to: id, placed } = toNow(c.id);
      const field = now
        .find((l) => l.id === id)
        ?.fields.find((f) => f.name === c.name);
      let part: Part | undefined = field;
      for (const step of c.path ?? [])
        part =
          typeof step === "number"
            ? part?.parts?.[step]
            : part?.parts?.find((p) => p.name === step);
      if (!placed || !field || field.locked) return false;
      return c.type === "unset"
        ? part?.value === undefined && !part?.parts
        : part?.value !== undefined && String(part.value) === String(c.value);
    });
  }

  /** The way to the saved content through what somebody else changed. */
  private async outside(from: string, base: string) {
    if (!this.models.has(base)) {
      const { client, document } = this;
      this.remember(await client.call("document.preview", { document }));
    }
    if (this.models.get(base)?.diagnostics.length)
      throw new StudioError(
        "edit_rejected",
        "Fix the syntax errors in this file before editing.",
      );
    this.followSaved();
    const trace = () => this.links.trace(from, base, this.left.has(from));
    const way = trace();
    if (way) return way;
    const [seen, now] = [this.modelOf(from), this.modelOf(base)];
    if (seen && now)
      this.links.jump(from, base, matchLayers(seen.layers, now.layers));
    const found = trace();
    if (!found) throw conflict();
    return found;
  }

  /** Compares each saved version with the one before, if this client did not make it. */
  private followSaved() {
    const revision = this.client.state?.documents[this.document]?.revision;
    const model = revision && this.modelOf(revision);
    if (!model || this.lastSaved?.revision === revision) return;
    const before = this.lastSaved;
    this.lastSaved = { revision, model };
    if (!before || this.way(before.revision, revision)) return;
    this.answered = [];
    this.links.jump(
      before.revision,
      revision,
      matchLayers(before.model.layers, model.layers),
    );
  }

  /** Takes over the answer to an edit. */
  private async take(
    {
      files: [file],
      seq,
    }: { files: Omit<DraftFile, "summary">[]; seq: number },
    base: string,
    pending: Pending,
    commands: readonly AnyCommand[],
    before: number,
  ) {
    this.remember({ ...file, diagnostics: [] });
    this.links.add(base, file.revision, file.nodes);
    (pending.before ??= new Set()).add(base).add(file.revision);
    // A newer position may be waiting already.
    if (pending.commands === commands) {
      if (this.pending.includes(pending)) {
        const others = this.answered.filter((p) => p !== pending);
        this.answered = [...others, pending].slice(-ANSWERS);
      }
      pending.result = file.revision;
      pending.seq = seq;
      const known = this.versions.indexOf(file.revision, before);
      pending.place = known < 0 ? this.arrive(file.revision) : known;
    }
    this.prune();
    await this.client.reached(seq);
    this.sync();
  }

  /**
   * Saves an edit that is complete with a single request. If the file changed before it arrived,
   * the edit is made for the new content and sent again.
   */
  private async runWhole(
    commands: readonly AnyCommand[],
    pending: Pending,
    {
      // Commands about code always come with a summary.
      summary = this.describe(
        commands as readonly NodeCommand[],
        this.modelOf(pending.base)?.layers,
      ),
      extend,
      create,
      free,
      beside,
    }: Pick<EditOptions, "summary" | "extend" | "create" | "free" | "beside">,
  ): Promise<EditResult | undefined> {
    const { client, document } = this;
    const patience = Date.now() + HELD_MS;
    const current = () =>
      this.reviewed()?.revision ?? client.state?.documents[document]?.revision;
    /** Takes over what an earlier try has saved, if nobody else changed the file since. */
    const saved = async (base: string) => {
      const now = current();
      if (!now || !(await this.isLastStep(commands, base, now))) return;
      const shown = await client.call("document.preview", { document });
      if (shown.revision !== now) return;
      const nodes = shown.model.layers.map(({ id }) => ({ from: id, to: id }));
      const files = [{ ...shown, document, nodes }];
      const { seq } = client.state!;
      await this.take(
        { files, seq },
        base,
        pending,
        commands,
        this.versions.length,
      );
      this.left.delete(now);
      return { revision: now, nodes };
    };
    if (!client.state?.documents[document]) await this.connection();
    for (let tries = 1; ; tries++) {
      await free?.();
      const open = this.reviewed();
      if (open && beside)
        throw new StudioError(
          "edit_rejected",
          "Accept or discard the draft of the assistant first.",
        );
      const base = current();
      if (!base) return undefined;
      const before = this.versions.length;
      try {
        const edits = await this.edits(commands, pending.base, base);
        if (!edits.length) {
          this.drop(pending);
          return { revision: base, nodes: [] };
        }
        const done = await this.awaiting<{ files: DraftFile[]; seq: number }>(
          open
            ? client.call("task.amend", { task: open.task.id, summary, edits })
            : client.call("task.run", {
                summary,
                edits: [...edits, ...(beside?.() ?? [])],
                ...(extend && { extend }),
                ...(create && { create }),
              }),
        );
        if (!open) this.isSaved(pending);
        const own = done.files.filter((f) => f.document === document);
        this.meant(own[0].revision);
        await this.take(
          { ...done, files: own },
          base,
          pending,
          commands,
          before,
        );
        const [{ revision, nodes }] = own;
        this.left.delete(revision);
        return { revision, nodes };
      } catch (e) {
        const { code } = e as StudioError;
        if (code === "lease_held" || code === "document_busy") {
          // Two windows saved at the same moment. The other one is done soon.
          if (!free && Date.now() > patience) throw e;
          await new Promise((resolve) => setTimeout(resolve, HELD_PAUSE_MS));
          tries--;
          continue;
        }
        // A server that restarted knows the session a moment before it has the document.
        if (
          code === "unavailable" ||
          code === "session_invalid" ||
          code === "document_not_found"
        ) {
          await this.connection();
          await this.refresh();
          // The draft is gone with the server, and the file must not get this in its place.
          if (open && this.reviewed()?.task.id !== open.task.id)
            throw interrupted();
          // It may have been saved before the answer got lost. Doing it twice is only right if the
          // file is what it was.
          if (current() !== base) {
            const done = open ? undefined : await saved(base);
            if (done) return done;
            // Values can be set again, if what they are about is what it was.
            if (open || !onlyValues(commands)) throw unanswered();
          }
          tries--;
          continue;
        }
        if (code !== "revision_conflict" || tries > 3) throw e;
        if (this.confirmed.get(pending)?.late) {
          const now = current();
          if (now && this.holds(commands, pending.base, now)) {
            this.drop(pending);
            return { revision: now, nodes: [] };
          }
        }
        await this.refresh();
        if (current() === base) throw e;
        // The same request again, for a server that saved it before it restarted.
        const done = open ? undefined : await saved(base);
        if (done) return done;
      }
    }
  }

  /** The answer has the model of the new version, so nobody has to fetch it meanwhile. */
  private async awaiting<T>(answer: Promise<T>) {
    this.answers++;
    try {
      return await answer;
    } finally {
      if (!--this.answers) setTimeout(() => this.sync());
    }
  }

  private async travel(
    op: "undo" | "redo",
    entry: HistoryEntry | undefined,
    { force, changed }: Agreed,
  ): Promise<EditResult> {
    this.conflict = this.error = null;
    this.travelAgain = () => this.travel(op, entry, { force, changed });
    return this.enqueue(async () => {
      const { client, document } = this;
      const open = entry ? undefined : this.reviewed();
      if (open) return this.travelByHand(op, open);
      const before = client.state!.documents[document]?.revision;
      // Asked again here, because the edits before this one in the queue are saved now.
      entry ??= this.nextStep(op);
      const possible = client.state!.history.entries.some(
        (e) => e.undone === (op === "redo") && e.id === entry?.id,
      );
      if (!entry || !possible) return { revision: before ?? "", nodes: [] };
      const { id, documents } = entry;
      const step = async (documents: string[]) =>
        client.call(`history.${op}`, {
          entry: id,
          ...(force && { force }),
          ...(changed && { changed }),
          leases: await this.acquire(documents),
        });
      const files = documents.map((d) => d.document);
      const done = await step(files).catch((e) => {
        // The step also changed other files.
        const { documents } = e instanceof StudioError ? e.details : {};
        if (e.code !== "lease_required" || !Array.isArray(documents)) throw e;
        return step([...new Set([...files, ...documents])]);
      });
      await client.reached(done.seq);
      const { revision } = client.state!.documents[document];
      if (before) this.leave(before);
      this.left.delete(revision);
      this.answered = [];
      this.sync();
      return {
        revision,
        nodes: [],
        entry,
        ...(done.kept && { kept: done.kept }),
      };
    });
  }

  /** Like `travel`, through what this person changed in the draft of an agent. */
  private async travelByHand(
    op: "undo" | "redo",
    { task, revision: before }: { task: Task; revision: string },
  ): Promise<EditResult> {
    const { client } = this;
    if (!task.byHand[op === "undo" ? "done" : "undone"].length)
      return { revision: before, nodes: [] };
    const done = await client.call(`task.amend.${op}`, { task: task.id });
    await client.reached(done.seq);
    const revision = this.reviewed()?.revision ?? before;
    this.leave(before);
    this.left.delete(revision);
    this.answered = [];
    this.sync();
    return { revision, nodes: [] };
  }

  /**
   * What undo or redo takes without an entry: the latest step of this session in this document. It
   * is undefined if a step in other files has to go first. See `stepElsewhere`.
   */
  nextStep(op: "undo" | "redo") {
    const { step, first } = this.steps(op);
    return first ? undefined : step;
  }

  /** The step of this session that comes next once this document has none, in other files. */
  stepElsewhere(op: "undo" | "redo") {
    const { step, first } = this.steps(op);
    if (step) return first;
    const { entries, ...next } = this.client.state!.history;
    const id = next[op][this.client.session];
    return entries.find((e) => e.id === id);
  }

  /**
   * Counts the steps of these documents as steps of the open one. They are the style sheets that it
   * uses, whose changes show on the same screen.
   */
  follow(documents: readonly string[]) {
    const { client, document } = this;
    const isNew = documents.some((d) => !this.sheets.has(d));
    for (const document of documents) this.sheets.add(document);
    const epoch = client.state?.epoch;
    if (this.sheets.size && (isNew || this.followed !== epoch)) {
      this.followed = epoch;
      // Before the next edit, which ends what could be redone in any of them.
      this.queue = this.queue.then(async () => {
        const params = { document, documents: [...this.sheets] };
        await client.call("history.follow", params).catch(() => {
          // The next time asks again.
          this.followed = undefined;
        });
      });
    }
    if (isNew) this.sync();
  }

  /**
   * Says that an edit of a style sheet was not made, because somebody else changed the same thing
   * meanwhile. `sheet` has to tell its rule.
   */
  refuseSheet(sheet: string, commands: readonly NodeCommand[], said: string) {
    this.begin(commands, "", sheet);
    this.fail(conflict(), { base: "", commands, said, sheet, dragged: false });
    this.notify();
  }

  /** Says that an edit was not made, and why: somebody else has the file, or changed too much. */
  refuse(commands: readonly NodeCommand[], base: string, reason: string) {
    this.begin(commands, base);
    const said = this.describe(commands, this.modelOf(base)?.layers);
    this.fail(new StudioError("lease_held", reason), {
      ...{ base, commands, said },
      dragged: false,
    });
    this.notify();
  }

  /** The same for what is more than commands, such as a duplicate of a layer that is gone. */
  refuseAction(said: string, reason: string) {
    const error = new StudioError("node_not_found", reason);
    this.fail(error, { base: "", commands: [], said, dragged: false });
    this.notify();
  }

  /** Saves an edit of a style sheet as one step in the history. */
  editSheet(
    document: string,
    revision: string,
    commands: readonly NodeCommand[],
    summary: string,
    /** Names the rule, for `refuseSheet`. */
    sheet: string,
  ): Promise<void> {
    this.begin(commands, revision, sheet);
    const { client } = this;
    return this.enqueue(
      async () => {
        const edits = commands.map((c) => ({ ...c, document, revision }));
        const patience = Date.now() + HELD_MS;
        for (;;)
          try {
            const { seq } = await client.call("task.run", { summary, edits });
            await client.reached(seq);
            return;
          } catch (e) {
            const { code } = e as StudioError;
            const held = code === "lease_held" || code === "document_busy";
            if (!held || Date.now() > patience) throw e;
            await new Promise((resolve) => setTimeout(resolve, HELD_PAUSE_MS));
          }
      },
      () => ({
        base: revision,
        commands,
        said: summary,
        sheet,
        dragged: false,
        again: () =>
          this.editSheet(document, revision, commands, summary, sheet),
      }),
    );
  }

  /** The step of this document that waits for the one in `stepElsewhere`, if there is one. */
  waitingStep(op: "undo" | "redo") {
    const { step, first } = this.steps(op);
    return first && step;
  }

  /** The next step in this document, and the one in other files that it has to wait for. */
  private steps(op: "undo" | "redo") {
    const { client, document, sheets } = this;
    // The step that goes first is at the front: for undo the latest, for redo what was undone last.
    const own = client.state!.history.entries.filter(
      (e) => e.owner === client.session && e.undone === (op === "redo"),
    );
    if (op === "undo") own.reverse();
    else own.sort((a, b) => (b.undoneAs ?? 0) - (a.undoneAs ?? 0));
    // What was changed in a file that came with a step builds on it.
    const files = (e: HistoryEntry) => [
      ...e.documents.map((d) => d.path),
      ...(e.created ? [e.created] : []),
    ];
    const step = own.find((e) =>
      e.documents.some(
        (d) => d.document === document || sheets.has(d.document),
      ),
    );
    if (!step) return {};
    const shared = new Set(files(step));
    const before = own.slice(0, own.indexOf(step));
    // Steps that share a file go in order, and those can wait for others in turn.
    let first: HistoryEntry | undefined;
    for (const entry of before.reverse())
      if (files(entry).some((d) => shared.has(d))) {
        first = entry;
        for (const d of files(entry)) shared.add(d);
      }
    return { step, first };
  }

  private leave(revision: string) {
    this.left.add(revision);
    if (this.left.size > 200)
      this.left.delete(this.left.values().next().value!);
  }

  /**
   * What the nodes an edit was made for are called in another revision. The way back is only open
   * from revisions this client left. If somebody else restores an old version, that is a change.
   */
  private way(from: string, to: string) {
    return this.left.has(from)
      ? this.links.between(from, to)
      : this.links.path(from, to);
  }

  private async acquire(documents = [this.document]) {
    const { leases, seq } = await this.client.call("lease.acquire", {
      documents,
      ttlMs: LEASE_MS,
    });
    const grants = leases.map(({ document, token }) => ({ document, token }));
    this.grants = [
      ...this.grants.filter((g) => !documents.includes(g.document)),
      ...grants,
    ];
    this.renewal ??= setInterval(() => {
      // A lease that is lost is reported by the event stream.
      this.client
        .call("lease.renew", { leases: this.grants, ttlMs: LEASE_MS })
        .catch(() => {});
    }, LEASE_MS / 3);
    await this.client.reached(seq);
    return grants;
  }

  private async release() {
    clearInterval(this.renewal);
    this.renewal = undefined;
    const leases = this.grants;
    this.grants = [];
    if (leases.length) await this.giveBack(leases);
  }
  /**
   * Another program that saves the file gives the lease a new token, of which this page can hear
   * later than it lets go. Nobody else could edit until the lease expires then.
   */
  private async giveBack(leases: LeaseGrant[]) {
    const { client } = this;
    for (;;)
      try {
        const { seq } = await client.call("lease.release", { leases });
        return await client.reached(seq);
      } catch (e) {
        const { code, seq } = e as StudioError;
        // It is gone already, or somebody handed it over again.
        if (code !== "lease_stale" || seq === undefined) return;
        await client.reached(seq);
        const now = leases.flatMap(({ document }) => {
          const lease = client.state?.leases[document];
          return lease?.owner === client.session
            ? [{ document, token: lease.token }]
            : [];
        });
        const isKnown = ({ document, token }: LeaseGrant) =>
          leases.some((l) => l.document === document && l.token === token);
        if (!now.length || (now.length === leases.length && now.every(isKnown)))
          return;
        leases = now;
      }
  }

  /** Rolls back what this session left open before a reload. */
  private async abandon() {
    const { client, document } = this;
    const { epoch, tasks, tokens } = leftoversOf(client);
    // The server gives the same IDs again after a restart, which leaves nothing open.
    if (client.state!.epoch !== epoch) return;
    for (const task of client.state!.tasks)
      if (
        isActive(task) &&
        tasks.has(task.id) &&
        task.actor === client.session &&
        task.attached.includes(document)
      )
        await client
          .call("task.rollback", { task: task.id })
          .then(({ seq }) => client.reached(seq))
          .catch(() => {});
    const lease = client.state!.leases[document];
    if (lease?.owner !== client.session || !tokens.has(lease.token)) return;
    this.grants = [{ document, token: lease.token }];
    await this.release();
  }

  private heard(message: ClientMessage) {
    if (
      message.type === "event" &&
      message.event === "lease.changed" &&
      message.data.lease?.owner === this.client.session
    ) {
      // An external save gives the lease a new token but keeps the owner.
      const { document, token } = message.data.lease;
      this.grants = this.grants.map((g) =>
        g.document === document ? { document, token } : g,
      );
      // A file that was handed to an agent comes back once its task ends. Without an edit that
      // needs it here, nobody else should have to wait until the lease expires.
      if (
        RETURNED.includes(message.data.reason) &&
        !this.waiting &&
        !this.locked
      )
        void this.giveBack([{ document, token }]);
    }
    this.interrupt();
    if (!this.client.state!.documents[this.document]) {
      // The server restarted and forgot the document. Its ID stays the same.
      if (message.type === "status" && message.status === "ready")
        this.opening = this.client
          .call("document.open", { path: this.path })
          .then(({ seq }) => this.client.reached(seq))
          .catch((e) => this.fail(e));
      if (this.state) this.notify();
      return;
    }
    if (this.state) this.sync();
  }

  private remember({
    revision,
    model,
    source,
    diagnostics,
  }: Omit<Shown, "model"> & { model: WireModel; source: string }) {
    this.models.delete(revision);
    this.models.set(revision, {
      revision,
      model: modelOf(model, source),
      diagnostics,
    });
    if (this.models.size > MODEL_LIMIT)
      this.models.delete(this.models.keys().next().value!);
  }

  /** Brings the state in line with the server, and fetches the model if it is not known. */
  private sync() {
    const current = working(this.client.state!, this.document);
    if (current && !this.models.has(current.revision)) void this.fetch();
    if (current) this.arrive(current.revision);
    this.followSaved();
    // That an edit was not made is not true any more if the file has it now, from whomever.
    if (this.refusals.last) {
      const saved = this.client.state!.documents[this.document]?.revision;
      this.refusals.settle((r) => this.isMade(r, saved));
    }
    this.prune();
    this.notify();
  }

  /** Whether the saved content has what an edit was going to do. */
  private isMade({ base, commands }: Refusal, saved: string | undefined) {
    if (!saved || saved === base || !commands.length) return false;
    if (!commands.every((c) => c.type === "remove"))
      return this.holds(commands, base, saved);
    const way =
      this.modelOf(saved) &&
      (this.way(base, saved) ?? this.links.trace(base, saved));
    return !!way && commands.every((c) => way(c.id) === null);
  }

  private async fetch(impatient = false) {
    if (this.fetching) return;
    // An answer on its way has the model. If it takes long, somebody else may be at work.
    if (this.answers && !impatient) {
      this.patience ??= setTimeout(() => {
        this.patience = undefined;
        const current = working(this.client.state!, this.document);
        if (current && !this.models.has(current.revision))
          void this.fetch(true);
      }, 1500);
      return;
    }
    this.fetching = true;
    try {
      const { document } = this;
      this.remember(await this.client.call("document.preview", { document }));
    } catch {
      // The file is missing or the connection is gone. An event follows when that changes.
      return;
    } finally {
      this.fetching = false;
    }
    this.sync();
  }

  /** Adds the latest content to `versions` and returns its place. */
  private arrive(revision: string) {
    if (this.versions.at(-1) !== revision) this.versions.push(revision);
    return this.versions.length - 1;
  }

  private drop(pending: Pending) {
    this.pending = this.pending.filter((p) => p !== pending);
    this.answered = this.answered.filter((p) => p !== pending);
    this.notify();
  }

  /** Forgets edits the screen shows by now. */
  private prune() {
    const { rendered } = this;
    const server = this.client.state;
    const current = server && working(server, this.document)?.revision;
    this.pending = this.pending.filter(({ base, result, seq, place }) => {
      if (!result) return true;
      // Without a renderer that tells, the model is what is shown.
      if (result === base || rendered === undefined) return false;
      // The screen shows the latest content. A later edit may have led back to this edit's base.
      if (rendered === current && server!.seq >= seq!) return false;
      return this.reachedVersion < place!;
    });
  }

  private draw(
    pending: Pick<Pending, "base" | "commands" | "passed">[],
    shown: string,
  ): NodeCommand[] {
    return pending.flatMap((edit) => {
      const { base } = edit;
      const commands = redrawn(edit, this.modelOf(base)?.layers);
      // An unknown revision may contain the edit already, because the screen can be faster than
      // the answer. Moving a node twice would be wrong, while setting a value twice is not.
      const names =
        this.way(base, shown) ??
        (commands.every(isValue) ? this.toDraft(base, shown) : undefined);
      if (!names) return [];
      return commands
        .map((c) =>
          isValue(c) || shown === base
            ? translated(c, names)
            : this.moveOn(commands, base, shown, names),
        )
        .filter((c) => c !== null);
    });
  }

  /** What a cancelled drag had can come back on purpose. */
  private meant(revision: string) {
    for (const { drafts } of this.cancelled) drafts.revisions.delete(revision);
  }

  /** The drags that were cancelled, for whoever renders the screen elsewhere. */
  dropped(): Dropped[] {
    this.forgetCancelled();
    const server = this.client.state;
    const restored = server && working(server, this.document)?.revision;
    return this.cancelled.map(({ base, drafts, over }) => ({
      base,
      drafts: [...drafts.revisions].filter(
        (revision) => over === undefined || revision !== restored,
      ),
      open: over === undefined,
    }));
  }
  private forgetCancelled() {
    const now = performance.now();
    this.cancelled = this.cancelled.filter(
      ({ over }) => over === undefined || now - over < LATE_MS,
    );
  }

  /** What puts back everything that a drag changed, as far as it can be drawn. */
  private undoing({ base, commands, passed }: Pending): NodeCommand[] {
    const layers = this.modelOf(base)?.layers ?? [];
    return (commands as NodeCommand[]).flatMap((c): NodeCommand[] => {
      if (c.type === "move") return [{ ...c, to: c.id }];
      if (isClass(c)) {
        const before = classesIn(layers, c.id);
        const came = [...(c.add ?? []), ...(passed?.get(c.id) ?? [])];
        return [
          {
            ...{ type: "class", id: c.id },
            add: (c.remove ?? []).filter((name) => before.includes(name)),
            remove: came.filter((name) => !before.includes(name)),
          },
        ];
      }
      if (c.type !== "set" || c.path) return [];
      const field = layers
        .find((l) => l.id === c.id)
        ?.fields.find((f) => f.name === c.name);
      return field?.value === undefined || field.locked
        ? []
        : [{ ...c, value: field.value }];
    });
  }

  /**
   * The screen can still get a draft after the drag was cancelled. It shows what was there before
   * until the restored source arrives.
   */
  private drawBack(shown: string, model: Model | undefined) {
    const server = this.client.state;
    this.forgetCancelled();
    return this.cancelled.flatMap((drag) => {
      const { base, drafts, commands, over } = drag;
      if (shown === base) return [];
      if (drafts.revisions.has(shown)) {
        const restored = over !== undefined && server;
        if (restored && working(server, this.document)?.revision === shown)
          return [];
        return this.draw([drag], shown);
      }
      // A draft can be faster than the answer that tells its name.
      if (over !== undefined || this.models.has(shown)) return [];
      const [move] = drafts.asked ?? [];
      if (move?.type !== "move") return commands.filter(isValue);
      // It has the node where it was dragged to, among the same siblings.
      const before = this.modelOf(base)?.layers;
      if (!model || !before || commands.length > 1) return [];
      const all = siblings(before, move.id);
      const now = siblings(model.layers, all[0]);
      const id = now[all.indexOf(move.to)];
      const to = now[all.indexOf(move.id)];
      return id && to && id !== to ? [{ type: "move" as const, id, to }] : [];
    });
  }

  /** The move that leads from an earlier position of a drag to the latest one. */
  private moveOn(
    commands: NodeCommand[],
    base: string,
    shown: string,
    names: (id: string) => string | null,
  ): NodeCommand | null {
    const [move] = commands;
    const before = this.modelOf(base)?.layers;
    const now = this.modelOf(shown)?.layers;
    const id = names(move.id);
    if (commands.length > 1 || move.type !== "move" || !before || !now || !id)
      return null;
    // The node takes the place of its target, and the others keep their order.
    const place = siblings(before, move.to).indexOf(move.to);
    const to = siblings(now, id)[place];
    return to && to !== id ? { type: "move", id, to } : null;
  }

  /** Like `way`, to a draft of this session whose edit the server has not answered yet. */
  private toDraft(base: string, revision: string) {
    const { client, document } = this;
    if (this.amending && this.reviewed()?.revision === revision)
      return this.way(base, this.amending);
    const saved = client.state!.documents[document]?.revision;
    const drafted = client.state!.tasks.some(
      (t) =>
        isActive(t) &&
        t.actor === client.session &&
        t.drafts.some(
          (d) => d.document === document && d.revision === revision,
        ),
    );
    return drafted && saved ? this.way(base, saved) : undefined;
  }

  private derive(shown: Shown): EditState {
    const { client, document } = this;
    const server = client.state!;
    const lease = server.leases[document];
    const current = working(server, document);
    const latest = this.models.get(current?.revision ?? "");
    const reports = server.diagnostics.filter(
      (r) => r.document === document && r.revision === current?.revision,
    );
    const syntax = latest?.diagnostics ?? [];
    const byHand = this.reviewed()?.task.byHand;
    const { last } = this.refusals;
    return {
      connected: client.status === "ready",
      model: shown.model,
      revision: shown.revision,
      source: current?.source ?? this.state?.source ?? "",
      savedRevision:
        server.documents[document]?.revision ?? this.state.savedRevision,
      deleted: server.documents[document]?.deleted ?? false,
      broken: syntax.length > 0,
      canUndo: byHand ? byHand.done.length > 0 : !!this.nextStep("undo"),
      canRedo: byHand ? byHand.undone.length > 0 : !!this.nextStep("redo"),
      // Those wait until somebody decided about the draft.
      elsewhere: {
        undo: !byHand && !!this.stepElsewhere("undo"),
        redo: !byHand && !!this.stepElsewhere("redo"),
      },
      lease: lease ? { ...lease, mine: lease.owner === client.session } : null,
      pendingTask: current?.task ?? null,
      busy: this.waiting > 0,
      unsent: this.unsent().length,
      diagnostics: [
        ...syntax.map((d) => ({ ...d, stage: "syntax" as const })),
        ...reports.flatMap((r) =>
          // The development server finds the same syntax errors.
          r.stage === "transform" && syntax.length
            ? []
            : r.diagnostics.map((d) => ({
                ...d,
                stage: r.stage,
                ...(r.session !== client.session && {
                  elsewhere: true as const,
                }),
              })),
        ),
      ],
      conflict:
        this.conflict ?? (!this.error && last?.outside ? last.problem : null),
      error:
        this.error ??
        (!this.conflict && last && !last.outside ? last.problem : null),
      refused: this.conflict || this.error ? [] : this.refusals.said,
      missed: this.missed.edits.length
        ? { saved: this.missed.saved, edits: [...this.missed.edits] }
        : null,
      overlay: this.drawnNow(this.rendered ?? shown.revision),
    };
  }

  private notify() {
    const server = this.client.state;
    const current = server && working(server, this.document);
    const latest = this.models.get(current?.revision ?? "");
    // Keep the last model until the next one is there and has no syntax errors.
    const shown = latest && !latest.diagnostics.length ? latest : this.state;
    const next = settle(this.state, this.derive({ ...shown, diagnostics: [] }));
    if (next === this.state) return;
    this.state = next;
    for (const listener of [...this.subscribers]) listener();
  }
}

/** What a person reads in the history, unless the page knows better words. */
function changeOf(
  commands: readonly NodeCommand[],
  layers: readonly Layer[] = [],
) {
  const ids = [...new Set(commands.map((c) => c.id))];
  if (ids.length > 1) return `Change ${ids.length} layers`;
  const layer = layers.find((l) => l.id === ids[0]);
  const name = layer?.fields.find((f) => f.name === nameAttribute)?.value;
  return `Change ${String(name || layer?.name || "a layer").slice(0, 60)}`;
}
