// The wire types of `apps/studio/server/PROTOCOL.md`.
import type {
  EditCommand,
  LayerScope,
  NodeCommand,
  WireModel,
} from "../../../../tooling/catalog";

/** Gives a style sheet another text. Only a person may send it. */
export type ReplaceSheet = { type: "replace_sheet"; code: string };

/** A catalog command that edits the source. Undo and redo are operations of the server. */
export type { EditCommand, NodeCommand };
/** A command of `apps/studio/server/crates/engine/CODE_API.md` that writes code. */
export type CodeCommand =
  | {
      type: "replace_declaration" | "replace_body";
      symbol: string;
      code: string;
    }
  | { type: "add_function"; component?: string; code: string; after?: string }
  | { type: "add_const"; component?: string; code: string; after?: string }
  | {
      type: "add_state";
      component: string;
      name: string;
      setter?: string;
      init?: string;
      valueType?: string;
    }
  | { type: "remove_declaration"; symbol: string }
  | {
      type: "add_import";
      module: string;
      name: string;
      alias?: string;
      typeOnly?: boolean;
    }
  | { type: "remove_import"; module: string; name: string; alias?: string }
  | { type: "set_attribute"; id: string; name: string; code: string }
  | {
      type: "remove_attribute";
      id: string;
      name: string;
    }
  | {
      type: "connect_state";
      id: string;
      name: string;
      /** Without it, the component has the state already. */
      init?: string;
      value: string;
      event: string;
      sets?: string;
      /** Where the event has the value, such as `currentTarget.value`. */
      reads?: string;
    }
  | { type: "rename_state"; id: string; value: string; name: string }
  | {
      type: "connect_event";
      id: string;
      event: string;
      state?: string;
      to?: "on" | "off" | "toggle";
      href?: string;
    }
  | { type: "insert_jsx"; id: string; code: string; index?: number }
  /** Puts an element around a text, or around the characters from `start` to `end`. */
  | {
      type: "wrap_text";
      id: string;
      name: string;
      start?: number;
      end?: number;
      code: string;
    }
  | { type: "replace_range"; range: string; code: string }
  | ReplaceSheet;
/** A single command of either kind. */
export type AnyCommand = NodeCommand | CodeCommand;
export type Edit = { document: string; revision: string } & (
  | EditCommand
  | CodeCommand
);
/** What a node is called after an edit. `to` is null when it is gone. */
export type NodeRemap = { from: string; to: string | null };

/** A `tool` serves the others, such as the development server. Nobody needs to see it. */
export type SessionKind = "human" | "ai" | "tool";
export type Session = {
  id: string;
  kind: SessionKind;
  /** Different from those of all other open sessions. */
  label: string;
  /** From 0 to 7. */
  color: number;
  connected: boolean;
};
export type ServerDocument = {
  id: string;
  path: string;
  revision: string;
  source: string;
  deleted: boolean;
};
export type LeaseGrant = { document: string; token: number };
export type Lease = LeaseGrant & {
  owner: string;
  delegatedFrom: string | null;
  expiresInMs: number;
};
/** What a task may do. A `batch` needs the operations of its commands. `class`, `list` and `renumber` need `set`. */
export type Operation = Exclude<
  NodeCommand["type"],
  "class" | "list" | "renumber"
>;
/** Design commands a task may allow, by their `type`. */
export const OPERATIONS: Operation[] = [
  "set",
  "unset",
  "insert",
  "move",
  "reparent",
  "wrap",
  "unwrap",
  "retag",
  "paste",
  "duplicate",
  "remove",
  "extract",
  "expose",
];
export type CodeKind = "jsx" | "logic";
/** One document, or named parts of it. Without any names it is the whole file. */
export type Target = {
  document: string;
  components?: string[] | null;
  /** Functions, or handlers such as `ProfileCard.toggleFollow`. */
  functions?: string[];
  /** Components of which only the JSX may change. */
  jsx?: string[];
};
export type Permissions = {
  targets: Target[];
  operations: Operation[];
  code: CodeKind[];
  /** Modules whose imports may change. */
  imports: string[];
};
export type ImportRef = {
  module: string;
  name: string;
  local?: string;
  typeOnly?: boolean;
};
/** What changed in a file, by symbol. */
export type ChangeSummary = {
  file: string;
  symbolsChanged: { name: string; change: "added" | "modified" | "removed" }[];
  importsAdded: ImportRef[];
  importsRemoved: ImportRef[];
  jsxNodesChanged: number;
  bytesChanged: number;
};
export type DocumentChange = ChangeSummary & { document: string };
/** Something that a draft can do and the file could not. See “What the code can reach” there. */
export type Capability = {
  document: string;
  kind:
    | "network"
    | "import"
    | "node"
    | "storage"
    | "clipboard"
    | "window"
    | "code"
    | "html";
  /** What does it, such as `fetch`, or the module that is loaded. */
  name: string;
  /** The other computer, if there is one and the source names it. */
  host: string | null;
  address: string | null;
  /** Why nobody can tell what is reached. */
  unclear:
    | "address"
    | "alias"
    | "computed"
    | "text"
    | "elsewhere"
    | "unreadable"
    | null;
  /** What to send as `acknowledge` once the person agreed to it. */
  grant: string | null;
  line: number;
  /** No `package.json` names the package. */
  missing: boolean;
};
/** Whether the code an AI session wrote may run in the preview. */
export type Execution = "not_needed" | "pending" | "approved" | "denied";
export type ExecutionPolicy = "ask" | "trusted-session" | "never";
export type TaskState =
  | "editing"
  | "previewed"
  | "submitted"
  | "committed"
  | "rolled_back"
  | "cancelled";
/** Who did something. The session may be gone by now. */
export type Author = { kind: SessionKind; label: string };
export type Expansion = Permissions & { id: string; reason: string };
export type Task = Permissions & {
  id: string;
  summary: string;
  /** All that was asked for, if the summary is only the start of it. */
  request?: string | null;
  /** What the page told besides about the last thing that was asked for. */
  context?: string | null;
  actor: string;
  by: Author;
  approver: string;
  /** The window of the approver is closed, so another one can take the task over. */
  unattended: boolean;
  attached: string[];
  /** The approver commits the result, not the actor. */
  review: boolean;
  /** What the actor said when it submitted the task. */
  note: string;
  state: TaskState;
  reason: string | null;
  step: number;
  execution: Execution;
  /** What the task did so far. */
  changes: DocumentChange[];
  /** What the drafts of an AI session can do that the files could not. */
  capabilities: Capability[];
  /** Every `grant` that the approver agreed to. */
  acknowledged: string[];
  expansion: Expansion | null;
  decisions: Record<string, boolean>;
  /** What the approver asked for after the request. */
  followUps: string[];
  /** The last of them has no result yet. */
  asked: boolean;
  /** What the compiler says about the drafts of an AI session. */
  types: TypeCheck;
  /** What the approver changed in the submitted draft, as summaries of steps to undo and redo. */
  byHand: ByHand;
  /** How often the draft was put on top of what something else saved. */
  rebased: number;
  /** The files whose drafts were discarded with the task. `task.read` has them, and `task.restore`. */
  lost: { document: string; path: string }[];
};
export type TypeCheck = {
  /**
   * `checking` still has the errors of the version before. It is `unknown` if there is nothing to
   * check with, such as in an app without TypeScript, and `failed` if there is and it gave no answer.
   */
  state: "unknown" | "checking" | "failed" | "done";
  /** How many there are. `errors` has the first 20. */
  count: number;
  errors: TypeProblem[];
};
/** In a file of the draft, or with a `path` in another one that the draft breaks. */
export type TypeProblem = { line: number; message: string } & (
  | { document: string; path?: undefined }
  | { path: string; document?: undefined }
);
export type ByHand = { done: string[]; undone: string[] };
export type Draft = {
  document: string;
  baseRevision?: string;
  revision: string;
  source: string;
  /** The last version that may run, if this one may not yet. */
  preview: { revision: string; source: string } | null;
};
export type DraftFile = {
  document: string;
  revision: string;
  source: string;
  model: WireModel;
  nodes: NodeRemap[];
  summary: ChangeSummary;
};
type DraftView = {
  task: Task;
  files: (Omit<DraftFile, "nodes" | "summary"> & {
    path: string;
    baseRevision: string;
    baseSource: string;
    summary: ChangeSummary | null;
  })[];
  commands: Edit[];
  /** The batches of the actor that `task.undo` can take back, oldest first. */
  steps: { documents: string[]; commands: Edit[] }[];
};
type Edited = { task: Task; files: DraftFile[]; applied: boolean };
/** What a person has selected. `null` fields could not be determined. */
export type Selection = {
  document: string;
  path: string;
  revision: string;
  node: string | null;
  name?: string;
  /** Its opening tag on one line, cut if it is long. */
  tag?: string | null;
  /** What the person calls the layer, if it has a name of its own. */
  label?: string;
  component?: string | null;
  line?: number;
  range?: { start: number; end: number } | null;
  /** What is selected with it. */
  others?: Omit<Selection, "document" | "path" | "revision" | "others">[];
};
export type OutlineSymbol = {
  name: string;
  kind: string;
  range: { start: number; end: number };
  bindings?: string[];
  imports?: ImportRef[];
  children?: OutlineSymbol[];
};
export type RangeHandle = {
  id: string;
  revision: string;
  kind: "declaration" | "statement" | "body" | "jsx" | "element" | "import";
  symbol: string;
  node?: string;
  range: { start: number; end: number };
  text: string;
};
export type HistoryEntry = {
  id: string;
  summary: string;
  task: string | null;
  actor: string;
  /** The session that undoes it: the actor, or the approver of an AI session. */
  owner: string;
  by: Author;
  at: number;
  undone: boolean;
  /** Set while it is undone. What was undone last has the highest number, and is redone first. */
  undoneAs: number | null;
  /** What an AI session wrote into it that a person agreed to by name. */
  acknowledged: Capability[];
  documents: {
    document: string;
    path: string;
    changes: ChangeSummary | null;
  }[];
  /** The path of a file that came with it. Changes of that build on this entry. */
  created?: string | null;
};
export type History = {
  entries: HistoryEntry[];
  /** The next entry of each session that has one. */
  undo: Record<string, string>;
  redo: Record<string, string>;
  /** Entries that a save outside Studio ended, oldest first. */
  lost: HistoryEntry[];
};
export type Diagnostic = { message: string; line?: number; column?: number };
export type Stage = "transform" | "render";
/** What a session found when it ran a revision of a document. */
export type Report = {
  document: string;
  revision: string;
  session: string;
  stage: Stage;
  diagnostics: Diagnostic[];
};
export type Recovery = { path: string; result: string }[];
export type Origin =
  | { kind: "save"; session: string }
  | { kind: "commit"; session: string; task: string }
  | { kind: "undo" | "redo"; session: string; entry: string }
  | { kind: "external" };

export type Snapshot = {
  sessions: Session[];
  documents: ServerDocument[];
  leases: Lease[];
  tasks: (Task & { drafts: Draft[] })[];
  history: History;
  diagnostics: Report[];
  selections: { session: string; selection: Selection }[];
  policy: { execution: ExecutionPolicy };
  recovery: Recovery | null;
};

/** An agent wants to see the screen. The page of `session` answers with `capture.resolve`. */
export type CaptureRequested = {
  capture: string;
  session: string;
  task: string;
  document: string;
  node: string | null;
  /** The width of the frame, or that of the one on the canvas. */
  width: number | null;
  /** A node that is or is in something closed, such as a dialog, to open for the picture. */
  show: string | null;
  /** Only the problems of the layout, and no picture. */
  layout: boolean;
};
/** Layers with a problem that a page can find by itself. */
type Problems = {
  /** They go on past the right edge of the frame, where they are cut off. */
  past?: string[];
  /** They go on past the bottom of a page that does not scroll. */
  bottom?: string[];
  /** A word goes on in the next line. */
  broken?: string[];
  /** They are larger than the room in the layer around them. */
  over?: string[];
};
export type Layout = Problems & { revision: string; frame: number };
/** A PNG file in base64. */
export type Picture = Problems & {
  data: string;
  width: number;
  height: number;
  revision: string;
  frame: number;
  cut: boolean;
  /** Files of the screen that the picture has in another version than the task. */
  outdated?: string[];
  /** Classes that the task brought and that no style sheet of the screen has a rule for. */
  unstyled?: string[];
  /** The person used the app before, which keeps its state, such as typed text. */
  used?: boolean;
};

export type Events = {
  "session.opened": { session: Session };
  "session.changed": { session: Session };
  "session.closed": { session: string; reason: string };
  "document.opened": { document: ServerDocument };
  "document.changed": {
    document: ServerDocument;
    previousRevision: string;
    origin: Origin;
  };
  "document.deleted": { document: string };
  "lease.changed": { document: string; lease: Lease | null; reason: string };
  "task.changed": { task: Task };
  "task.draft": {
    task: string;
    step: number;
    state: TaskState;
    execution: Execution;
    changes: DocumentChange[];
    capabilities: Capability[];
    acknowledged: string[];
    types: TypeCheck;
    byHand: ByHand;
    rebased: number;
    drafts: Draft[];
  };
  "selection.changed": { session: string; selection: Selection | null };
  "capture.requested": CaptureRequested;
  /** For the development server, which has the compiler. */
  "check.requested": {
    check: string;
    /** Only this task waits for it, whose drafts may change again soon. */
    task: string | null;
  };
  "history.changed": { history: History };
  "preview.reported": Report;
  /** What can be edited is described anew. The model of the same revision can be another one. */
  "catalog.changed": Record<string, never>;
  /** The components that a file exports take something else now, which other files can use. */
  "components.changed": { document: string };
  "recovery.finished": { files: Recovery };
};
export type ServerEvent = {
  [E in keyof Events]: {
    type: "event";
    epoch: string;
    seq: number;
    event: E;
    data: Events[E];
  };
}[keyof Events];
export type ServerMessage =
  | { type: "snapshot"; epoch: string; seq: number; state: Snapshot }
  | ServerEvent;

type Revisions = { document: string; revision: string }[];
type Travel = {
  params: {
    leases: LeaseGrant[];
    document?: string;
    entry?: string;
    /** Also if somebody else changed the same nodes since. */
    force?: boolean;
    /**
     * What becomes of a file that came with the entry and was changed since: its content goes back
     * into the file it is from, or it stays.
     */
    changed?: "bring_back" | "keep";
  };
  result: {
    entry: HistoryEntry;
    documents: Revisions;
    /** The path of a file that the step could not take away. */ kept:
      | string
      | null;
  };
};
type None = Record<string, never>;

/** A TSX file of the workspace. */
export type Candidate = {
  path: string;
  /** It has a default export, as screens do. Other files hold the parts of screens. */
  screen?: boolean;
  /** Why it cannot be shown as a screen. */
  problem?: string;
};

export type Operations = {
  "session.open": {
    params: {
      kind: SessionKind;
      label: string;
      idleMs?: number;
      /** The key from before a restart, to go on with the same history and drafts. */
      resume?: string;
    };
    result: { session: Session; key: string; sessionTtlMs: number };
  };
  "session.close": { params: None; result: None };
  "state.read": { params: None; result: Snapshot };
  "workspace.list": {
    params: None;
    result: { files: Candidate[]; truncated: boolean };
  };
  "document.open": {
    params: { path: string };
    result: { document: ServerDocument & { model: WireModel } };
  };
  /** Writes a new file, which must not exist yet. */
  "document.create": {
    params: { path: string; source: string };
    result: { document: ServerDocument & { model: WireModel } };
  };
  /** From now on this session replaces the file although it is read-only. Only for people. */
  "document.overwrite": { params: { document: string }; result: None };
  "document.read": {
    params: { document: string };
    result: { document: ServerDocument & { model: WireModel } };
  };
  "document.preview": {
    params: { document: string; revision?: string };
    result: {
      document: string;
      path: string;
      revision: string;
      savedRevision: string;
      task: string | null;
      step: number | null;
      /** The revision of the draft that may not run yet. The rest is the last one that may. */
      withheld: { revision: string; execution: Execution } | null;
      /** A browser has rendered this revision without an error. */
      ran: boolean;
      source: string;
      code: string;
      model: WireModel;
      diagnostics: Diagnostic[];
    };
  };
  /** The file for a component that an `extract` with a module is about. Nothing is written. */
  "document.extract": {
    params: {
      document: string;
      revision: string;
      id: string;
      to?: string;
      name: string;
      /** Where the file will be, as in the command. Next to this one if omitted. */
      module?: string;
      scope?: LayerScope;
    };
    result: { document: string; source: string };
  };
  "document.outline": {
    params: { document: string; task?: string };
    result: {
      document: string;
      outline: { file: string; revision: string; symbols: OutlineSymbol[] };
    };
  };
  "document.ranges": {
    params: { document: string; task: string };
    result: { document: string; revision: string; ranges: RangeHandle[] };
  };
  "document.save": {
    params: LeaseGrant & { baseRevision: string; source: string };
    result: {
      document: string;
      revision: string;
      changed: boolean;
      entry: string | null;
    };
  };
  "lease.acquire": {
    params: { documents: string[]; ttlMs?: number };
    result: { leases: Lease[] };
  };
  "lease.renew": {
    params: { leases: LeaseGrant[]; ttlMs?: number };
    result: { leases: Lease[] };
  };
  "lease.release": { params: { leases: LeaseGrant[] }; result: None };
  "lease.delegate": {
    params: {
      leases: LeaseGrant[];
      to: string;
      ttlMs?: number;
      settle?: "commit" | "rollback";
    };
    result: { leases: Lease[] };
  };
  "lease.reclaim": {
    params: { documents: string[] };
    result: { leases: Lease[] };
  };
  "task.begin": {
    params: {
      summary: string;
      /** All that is asked of an AI session, if the summary is only the start of it. */
      request?: string;
      /** What the page knows about it and the person did not write. */
      context?: string;
      actor?: string;
      targets: Target[];
      operations?: Operation[];
      code?: CodeKind[];
      imports?: string[];
      review?: boolean;
      leases: LeaseGrant[];
      settle?: "commit" | "rollback";
    };
    result: { task: Task };
  };
  "task.apply": {
    params: { task: string; edit: Edit };
    result: Edited;
  };
  "task.batch": {
    params: {
      task: string;
      edits: Edit[];
      fromBase?: boolean;
      dryRun?: boolean;
    };
    result: Edited;
  };
  /** Takes back the last batches of the actor. `DraftView` lists them. */
  "task.undo": { params: { task: string; steps: number }; result: Edited };
  "task.read": { params: { task: string }; result: DraftView };
  "task.preview": { params: { task: string }; result: DraftView };
  "task.submit": {
    params: { task: string; step: number; note?: string };
    result: { task: Task };
  };
  "task.execution.resolve": {
    params: {
      task: string;
      step: number;
      approve: boolean;
      /** The `grant` of every capability that the person agreed to. */
      acknowledge?: string[];
    };
    result: { task: Task };
  };
  "task.run": {
    params: {
      summary: string;
      edits: Edit[];
      extend?: string;
      create?: { path: string; source: string };
    };
    result: {
      task: Task;
      files: DraftFile[];
      entry: string | null;
      documents: Revisions;
    };
  };
  /** The approver changes one file of a submitted draft. */
  "task.amend": {
    params: {
      task: string;
      summary: string;
      edits: Edit[];
      /** Names a drag. Each request of it replaces the one before. */
      gesture?: string;
    };
    result: Edited;
  };
  "task.amend.undo": {
    params: { task: string; gesture?: string };
    result: { task: Task };
  };
  "task.amend.redo": { params: { task: string }; result: { task: Task } };
  "task.commit": {
    params: {
      task: string;
      step: number;
      shown?: boolean;
      acknowledge?: string[];
    };
    result: { task: Task; entry: string | null; documents: Revisions };
  };
  /** `force` discards the draft of an AI session that another window answers for. */
  "task.rollback": {
    /** An AI session that changed nothing can leave its answer as `note`. */
    params: { task: string; force?: boolean; note?: string };
    result: { task: Task };
  };
  /** Answers from now on for the work of an AI session whose approver is gone. */
  "task.adopt": { params: { task: string }; result: { task: Task } };
  /**
   * Asks for more on a submitted draft. `actor` is its AI session, or another one if that is gone,
   * which then needs no request.
   */
  "task.continue": {
    params: {
      task: string;
      actor: string;
      request?: string;
      context?: string;
    };
    result: { task: Task };
  };
  /** Opens a cancelled task again with what still fits. Counts pieces of its diff. */
  "task.restore": {
    params: { task: string };
    result: { task: Task; applied: number; left: number };
  };
  "task.expand": {
    params: {
      task: string;
      targets?: Target[];
      operations?: Operation[];
      code?: CodeKind[];
      imports?: string[];
      reason: string;
    };
    /** `expansion` is its ID in `decisions`. The same request gets the answer it had. */
    result: { task: Task; expansion: string };
  };
  "task.resolve": {
    params: {
      task: string;
      expansion: string;
      approve: boolean;
      leases?: LeaseGrant[];
    };
    result: { task: Task };
  };
  "task.attach": {
    params: { task: string; leases: LeaseGrant[] };
    result: { task: Task };
  };
  /** The server reads the file with the catalog again. Tool sessions only. */
  "catalog.reload": { params: None; result: None };
  "preview.report": { params: Omit<Report, "session">; result: None };
  "selection.publish": {
    params: {
      selection: {
        document: string;
        revision: string;
        node?: string;
        others?: string[];
      } | null;
    };
    result: { selection: Selection | null };
  };
  /** What style sheets give the elements under a condition only, in words. */
  "conditions.publish": {
    params: {
      document: string;
      revision: string;
      nodes: Record<string, Record<string, string[]>>;
    };
    result: None;
  };
  /** Null for a document that no page shows. */
  "conditions.read": {
    params: { document: string };
    result: {
      conditions: {
        revision: string;
        nodes: Record<string, Record<string, string[]>>;
      } | null;
    };
  };
  "capture.resolve": {
    params: {
      capture: string;
      picture?: Picture;
      layout?: Layout;
      problem?: string;
    };
    result: None;
  };
  /** Tool sessions only, like `check.resolve`. */
  "check.files": {
    params: { check: string };
    result: {
      files: { document: string; path: string; source: string; base: string }[];
    };
  };
  "check.resolve": {
    params: {
      check: string;
      /** What the draft has and its base had not. */
      errors?: TypeProblem[];
      problem?: string;
      /** There is nothing to check with. */
      unavailable?: boolean;
    };
    result: None;
  };
  /** Counts the steps of `documents` as steps of `document`. */
  "history.follow": {
    params: { document: string; documents: string[] };
    result: None;
  };
  "history.undo": Travel;
  "history.redo": Travel;
  "history.read": {
    params: { entry: string };
    result: {
      entry: Omit<HistoryEntry, "documents"> & {
        commands: Edit[];
        files: {
          document: string;
          path: string;
          /** The whole text. */
          before: string;
          after: string;
          revisions: { before: string; after: string };
          changes: ChangeSummary | null;
        }[];
      };
    };
  };
};
export type OperationName = keyof Operations;
export type Params<O extends OperationName> = Operations[O]["params"];
export type Result<O extends OperationName> = Operations[O]["result"];

/** An answer of the server that is not a success. The codes are listed in PROTOCOL.md. */
export class StudioError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
    /** The last event that the refusal may depend on. See `StudioClient.reached`. */
    readonly seq?: number,
  ) {
    super(message);
    this.name = "StudioError";
  }
}
