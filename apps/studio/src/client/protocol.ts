// The wire types of `apps/studio/server/PROTOCOL.md`.
import type {
  EditCommand,
  Model,
  NodeCommand,
} from "../../../../tooling/catalog";

/** A catalog command that edits the source. Undo and redo are operations of the server. */
export type { EditCommand, NodeCommand };
export type Edit = { document: string; revision: string } & EditCommand;
/** What a node is called after an edit. `to` is null when it is gone. */
export type NodeRemap = { from: string; to: string | null };

export type SessionKind = "human" | "ai";
export type Session = {
  id: string;
  kind: SessionKind;
  label: string;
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
/** What a task may do. A `batch` needs the operations of its commands. */
export type Operation = NodeCommand["type"];
export const operations: Operation[] = [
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
];
export type Target = { document: string; components?: string[] | null };
export type TaskState =
  | "editing"
  | "previewed"
  | "committed"
  | "rolled_back"
  | "cancelled";
export type Task = {
  id: string;
  summary: string;
  actor: string;
  approver: string;
  targets: Target[];
  attached: string[];
  operations: Operation[];
  state: TaskState;
  reason: string | null;
  step: number;
  expansion: {
    id: string;
    targets: Target[];
    operations: Operation[];
    reason: string;
  } | null;
  decisions: Record<string, boolean>;
};
export type Draft = {
  document: string;
  baseRevision?: string;
  revision: string;
  source: string;
};
export type DraftFile = {
  document: string;
  revision: string;
  source: string;
  model: Model;
  nodes: NodeRemap[];
};
export type HistoryEntry = {
  id: string;
  summary: string;
  task: string | null;
  actor: string;
  at: number;
  undone: boolean;
  documents: { document: string; path: string }[];
};
export type History = {
  entries: HistoryEntry[];
  undo: string | null;
  redo: string | null;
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
  recovery: Recovery | null;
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
  "task.draft": { task: string; step: number; drafts: Draft[] };
  "history.changed": { history: History };
  "preview.reported": Report;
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
  params: { leases: LeaseGrant[]; document?: string; entry?: string };
  result: { entry: HistoryEntry; documents: Revisions };
};
type None = Record<string, never>;

export type Operations = {
  "session.open": {
    params: { kind: SessionKind; label: string };
    result: { session: Session; key: string; sessionTtlMs: number };
  };
  "session.close": { params: None; result: None };
  "state.read": { params: None; result: Snapshot };
  "document.open": {
    params: { path: string };
    result: { document: ServerDocument & { model: Model } };
  };
  "document.read": {
    params: { document: string };
    result: { document: ServerDocument & { model: Model } };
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
      source: string;
      code: string;
      model: Model;
      diagnostics: Diagnostic[];
    };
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
      actor?: string;
      targets: Target[];
      operations: Operation[];
      leases: LeaseGrant[];
      settle?: "commit" | "rollback";
    };
    result: { task: Task };
  };
  "task.apply": {
    params: { task: string; edit: Edit };
    result: { task: Task; files: DraftFile[] };
  };
  "task.batch": {
    params: { task: string; edits: Edit[]; fromBase?: boolean };
    result: { task: Task; files: DraftFile[] };
  };
  "task.preview": {
    params: { task: string };
    result: {
      task: Task;
      files: (Omit<DraftFile, "nodes"> & {
        path: string;
        baseRevision: string;
        baseSource: string;
      })[];
      commands: Edit[];
    };
  };
  "task.commit": {
    params: { task: string; step: number };
    result: { task: Task; entry: string | null; documents: Revisions };
  };
  "task.rollback": { params: { task: string }; result: { task: Task } };
  "task.expand": {
    params: {
      task: string;
      targets?: Target[];
      operations?: Operation[];
      reason: string;
    };
    result: { task: Task };
  };
  "task.resolve": {
    params: { task: string; expansion: string; approve: boolean };
    result: { task: Task };
  };
  "task.attach": {
    params: { task: string; leases: LeaseGrant[] };
    result: { task: Task };
  };
  "preview.report": { params: Omit<Report, "session">; result: None };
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
          before: string;
          after: string;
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
  ) {
    super(message);
    this.name = "StudioError";
  }
}
