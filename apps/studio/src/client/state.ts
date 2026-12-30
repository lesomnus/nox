import type {
  Draft,
  ExecutionPolicy,
  History,
  Lease,
  Recovery,
  Report,
  Selection,
  ServerDocument,
  ServerMessage,
  Session,
  Snapshot,
  Task,
} from "./protocol";

export type TaskWithDrafts = Task & { drafts: Draft[] };
/** The server's public state as of event `seq`. Every change makes a new object. */
export type ServerState = {
  epoch: string;
  seq: number;
  sessions: Record<string, Session>;
  documents: Record<string, ServerDocument>;
  leases: Record<string, Lease>;
  /** Oldest first. */
  tasks: TaskWithDrafts[];
  history: History;
  diagnostics: Report[];
  /** What people have selected, by session. */
  selections: Record<string, Selection>;
  policy: { execution: ExecutionPolicy };
  recovery: Recovery | null;
};

export const isActive = (task: Task) =>
  task.state === "editing" ||
  task.state === "previewed" ||
  task.state === "submitted";

/**
 * Whether a session can go on with this draft by hand. An agent has finished it, the session has
 * to decide about it, and the screen shows it as it is.
 */
export const isAmendable = (task: Task, session: string | null) =>
  task.state === "submitted" &&
  task.approver === session &&
  task.actor !== session &&
  task.execution !== "pending" &&
  task.execution !== "denied";

const by = <T, K extends string>(items: T[], key: (item: T) => K) =>
  Object.fromEntries(items.map((item) => [key(item), item])) as Record<K, T>;

function without<T>(record: Record<string, T>, key: string) {
  const { [key]: _, ...rest } = record;
  return rest;
}

function load(epoch: string, seq: number, state: Snapshot): ServerState {
  return {
    ...state,
    epoch,
    seq,
    sessions: by(state.sessions, (s) => s.id),
    documents: by(state.documents, (d) => d.id),
    leases: by(state.leases, (l) => l.document),
    selections: Object.fromEntries(
      state.selections.map((s) => [s.session, s.selection]),
    ),
  };
}

const CLOSED_LIMIT = 100;
function withTask(tasks: TaskWithDrafts[], task: Task) {
  const known = tasks.find((t) => t.id === task.id);
  const next = {
    ...task,
    drafts: known && isActive(task) ? known.drafts : [],
  };
  if (known) return tasks.map((t) => (t === known ? next : t));
  const closed = tasks.filter((t) => !isActive(t));
  const gone = new Set(
    closed.slice(0, Math.max(0, closed.length - CLOSED_LIMIT)),
  );
  return [...tasks.filter((t) => !gone.has(t)), next];
}

/** Applies a message of the event stream. Returns undefined if an event is missing before it. */
export function reduce(
  state: ServerState | undefined,
  message: ServerMessage,
): ServerState | undefined {
  // A snapshot replaces everything, at any time.
  if (message.type === "snapshot")
    return load(message.epoch, message.seq, message.state);
  if (!state || message.epoch !== state.epoch || message.seq !== state.seq + 1)
    return undefined;
  const next = { ...state, seq: message.seq };
  switch (message.event) {
    case "session.opened":
    case "session.changed": {
      const { session } = message.data;
      return {
        ...next,
        sessions: { ...state.sessions, [session.id]: session },
      };
    }
    case "session.closed":
      return {
        ...next,
        sessions: without(state.sessions, message.data.session),
        selections: without(state.selections, message.data.session),
      };
    case "document.opened":
    case "document.changed": {
      const { document } = message.data;
      return {
        ...next,
        documents: { ...state.documents, [document.id]: document },
      };
    }
    case "document.deleted": {
      const document = state.documents[message.data.document];
      if (!document) return next;
      return {
        ...next,
        documents: {
          ...state.documents,
          [document.id]: { ...document, deleted: true },
        },
      };
    }
    case "lease.changed": {
      const { document, lease } = message.data;
      return {
        ...next,
        leases: lease
          ? { ...state.leases, [document]: lease }
          : without(state.leases, document),
      };
    }
    case "task.changed":
      return { ...next, tasks: withTask(state.tasks, message.data.task) };
    case "task.draft": {
      const { task: id, drafts, ...rest } = message.data;
      const changed = drafts.map((d) => ({
        ...d,
        // A task starts from the content on disk and ends when that changes.
        baseRevision: d.baseRevision ?? state.documents[d.document]?.revision,
      }));
      return {
        ...next,
        tasks: state.tasks.map((task) =>
          task.id !== id
            ? task
            : {
                ...task,
                ...rest,
                drafts: [
                  ...task.drafts.filter(
                    (d) => !changed.some((c) => c.document === d.document),
                  ),
                  ...changed,
                ],
              },
        ),
      };
    }
    case "selection.changed": {
      const { session, selection } = message.data;
      return {
        ...next,
        selections: selection
          ? { ...state.selections, [session]: selection }
          : without(state.selections, session),
      };
    }
    case "history.changed":
      return { ...next, history: message.data.history };
    case "preview.reported": {
      const report = message.data;
      const others = state.diagnostics.filter(
        (r) =>
          r.document !== report.document ||
          (r.revision === report.revision &&
            (r.session !== report.session || r.stage !== report.stage)),
      );
      return {
        ...next,
        diagnostics: report.diagnostics.length ? [...others, report] : others,
      };
    }
    case "recovery.finished":
      return { ...next, recovery: message.data.files };
    default:
      return next;
  }
}

export type Working = {
  revision: string;
  source: string;
  task?: TaskWithDrafts;
};
/**
 * The draft of the open task on a document, or else its content on disk. Of a draft that may not
 * run yet, this is the last version that may.
 */
export function working(state: ServerState, id: string): Working | undefined {
  const document = state.documents[id];
  if (!document) return undefined;
  const task = state.tasks.find((t) => isActive(t) && t.attached.includes(id));
  const draft = task?.drafts.find((d) => d.document === id);
  // Between an external save and the end of the task it cancels, the draft no longer counts.
  const current =
    draft &&
    (draft.baseRevision === document.revision ||
      draft.revision === document.revision);
  const { revision, source } = current ? (draft.preview ?? draft) : document;
  return { revision, source, task };
}
