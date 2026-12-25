import type { Layer, Model } from "../../../../tooling/catalog";
import type { ClientMessage, StudioClient } from "./client";
import { Links } from "./links";
import {
  OPERATIONS,
  StudioError,
  type Diagnostic,
  type DraftFile,
  type EditCommand,
  type Lease,
  type LeaseGrant,
  type NodeRemap,
  type Stage,
  type Task,
} from "./protocol";
import { isActive, working } from "./state";

export type Problem = { code: string; message: string };
export type EditResult = {
  /** The revision on disk after the edit. */
  revision: string;
  /** What the nodes of the edited revision are called now. Empty after undo and redo. */
  nodes: NodeRemap[];
};
export type EditOptions = {
  /** The revision the node IDs come from. Default: `state.revision`. */
  at?: string;
  /** Shown in the history. */
  summary?: string;
};

export type EditState = {
  /** False while the connection to the server is interrupted. Edits wait for it. */
  connected: boolean;
  /** The layers and properties of the working document, including anyone's draft. */
  model: Model;
  /** The revision of `model`. */
  revision: string;
  /** The revision on disk. It differs from `revision` during a gesture or another task. */
  savedRevision: string;
  /** The working document has syntax errors. `model` is the last one without. */
  broken: boolean;
  canUndo: boolean;
  canRedo: boolean;
  lease: (Lease & { mine: boolean }) | null;
  /** The open task on this document, of any session. */
  pendingTask: Task | null;
  /** An edit of this client is on its way. */
  busy: boolean;
  /** What went wrong when the working document was parsed, transformed or rendered. */
  diagnostics: (Diagnostic & { stage: Stage | "syntax" })[];
  /** The source changed under an edit of this client, which was dropped. `dismiss` clears it. */
  conflict: Problem | null;
  /** Why the last edit was refused. The next edit or `dismiss` clears it. */
  error: Problem | null;
  /**
   * Edits the rendered screen does not show yet, with the node IDs of the rendered revision.
   * Draw them on top of it. See `applyOverlay`.
   */
  overlay: EditCommand[];
};

/** A drag or a scrub: many positions, one step in the history. */
export type Gesture = {
  /**
   * Shows a new position. Node IDs are always those from the start of the gesture. A `set`
   * replaces an earlier one of the same property, and a `move` or `insert` replaces an earlier
   * `move` or `insert`. Values that arrive faster than the server answers are skipped.
   */
  update(command: EditCommand | EditCommand[]): void;
  /** Saves the last position. */
  commit(): Promise<EditResult>;
  /** Restores the content from before the gesture. */
  cancel(): Promise<void>;
};

type Pending = {
  base: string;
  commands: EditCommand[];
  /** The revision that contains the commands, and the event that announced it, once known. */
  result?: string;
  seq?: number;
};
type Shown = { revision: string; model: Model; diagnostics: Diagnostic[] };

const LEASE_MS = 60_000;
const MODEL_LIMIT = 30;
const interrupted = () =>
  new StudioError(
    "interrupted",
    "The edit server restarted during this edit. Try again.",
  );
const changedOutside = new Set(["external_change", "deleted"]);
const conflict = () =>
  new StudioError(
    "revision_conflict",
    "Source changed. Review the latest version before editing.",
  );

const translated = (
  command: EditCommand,
  to: (id: string) => string | null,
): EditCommand | null => {
  const id = to(command.id);
  if (id === null) return null;
  if (command.type !== "move") return { ...command, id };
  const target = to(command.to);
  return target === null ? null : { ...command, id, to: target };
};

/** Edits one document the way a user interface does. */
export class EditSession {
  private state!: EditState;
  private subscribers = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private links = new Links();
  private models = new Map<string, Shown>();
  private fetching = false;
  private pending: Pending[] = [];
  /** The revision on the screen, if whoever renders it tells. */
  private rendered: string | undefined;
  private failed: string | undefined;
  private grants: LeaseGrant[] = [];
  private renewal: ReturnType<typeof setInterval> | undefined;
  private locked = false;
  private conflict: Problem | null = null;
  private error: Problem | null = null;
  private stop: () => void;

  /** Opens a document by its path in the workspace. */
  static async open(client: StudioClient, path: string) {
    await client.connect();
    const { document, seq } = await client.call("document.open", { path });
    await client.reached(seq);
    const session = new EditSession(client, document.id, path);
    session.models.set(document.revision, {
      revision: document.revision,
      model: document.model,
      diagnostics: [],
    });
    session.state = session.derive(session.models.get(document.revision)!);
    await session.abandon();
    session.sync();
    return session;
  }

  private constructor(
    readonly client: StudioClient,
    readonly document: string,
    private path: string,
  ) {
    this.stop = client.listen((message) => this.heard(message));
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

  insert(id: string, name: string, options?: EditOptions) {
    return this.apply({ type: "insert", id, name }, options);
  }

  move(id: string, to: string, options?: EditOptions) {
    return this.apply({ type: "move", id, to }, options);
  }

  /**
   * Saves one or more commands as one step in the history. Edits run one after another. If an
   * earlier edit of this client renumbered the nodes, the IDs are translated.
   */
  async apply(command: EditCommand | EditCommand[], options?: EditOptions) {
    const gesture = this.gesture(options);
    gesture.update(command);
    return gesture.commit();
  }

  /** Starts a drag or a scrub. The server hears of it with the first `update`. */
  gesture({ at, summary }: EditOptions = {}): Gesture {
    const base = at ?? this.state.revision;
    const pending: Pending = { base, commands: [] };
    const commands = new Map<string, EditCommand>();
    let dirty = false;
    let ending: "commit" | "cancel" | undefined;
    let wake = () => {};
    let work: Promise<EditResult> | undefined;

    const update: Gesture["update"] = (command) => {
      if (ending) return;
      for (const next of [command].flat()) {
        const set = next.type === "set";
        const key = set ? `${next.id} ${next.name}` : "structure";
        // The latest command goes last, also when it replaces one.
        commands.delete(key);
        commands.set(key, next);
      }
      dirty = true;
      pending.commands = [...commands.values()];
      pending.result = undefined;
      // The screen may have caught up with the position before this one.
      if (!this.pending.includes(pending)) this.pending.push(pending);
      if (!work) {
        this.conflict = this.error = null;
        work = this.enqueue(() => this.perform(gesture));
        // `commit` and `cancel` tell the caller. The state tells everyone else.
        work.catch(() => {
          ending ??= "cancel";
        });
      }
      this.notify();
      wake();
    };
    const gesture = {
      pending,
      summary,
      /** The commands to send, or how the gesture ended. */
      next: async (failed: () => StudioError | undefined) => {
        for (;;) {
          const error = failed();
          if (error) throw error;
          if (ending === "cancel") return "cancel" as const;
          if (dirty) {
            dirty = false;
            return pending.commands;
          }
          if (ending) return ending;
          await new Promise<void>((resolve) => {
            wake = resolve;
            this.interrupt = resolve;
          });
        }
      },
    };
    const end = (how: "commit" | "cancel") => {
      ending ??= how;
      wake();
    };
    return {
      update,
      commit: async () => {
        end("commit");
        return (await work) ?? { revision: base, nodes: [] };
      },
      cancel: async () => {
        end("cancel");
        this.drop(pending);
        await work?.catch(() => {});
      },
    };
  }

  undo() {
    return this.travel("history.undo");
  }

  redo() {
    return this.travel("history.redo");
  }

  /** What a node of one revision is called in another, or null if that is unknown. */
  resolve(id: string, from: string, to = this.state.revision) {
    return this.links.path(from, to)?.(id) ?? null;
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

  dismiss() {
    this.conflict = this.error = null;
    this.notify();
  }

  /** Tells that the screen shows this revision without an error. */
  renderSucceeded(revision: string) {
    this.rendered = revision;
    this.prune();
    this.notify();
    if (this.failed === undefined) return;
    this.failed = undefined;
    void this.report(revision, []);
  }

  /** Tells everyone that this revision throws. The screen should keep showing the last good one. */
  renderFailed(revision: string, error: unknown) {
    this.failed = revision;
    const message = error instanceof Error ? error.message : String(error);
    void this.report(revision, [
      { message: message.slice(0, 1000) || "Error" },
    ]);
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

  private async enqueue<T>(run: () => Promise<T>): Promise<T> {
    this.waiting++;
    const result = this.queue.then(async () => {
      try {
        return await run();
      } catch (e) {
        this.fail(e);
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

  private fail(e: unknown) {
    const { code, message, details } =
      e instanceof StudioError
        ? e
        : new StudioError("failed", e instanceof Error ? e.message : String(e));
    const outside =
      code === "revision_conflict" ||
      (code === "task_closed" && changedOutside.has(String(details.reason)));
    if (outside) this.conflict = { code, message: conflict().message };
    else this.error = { code, message };
  }

  private async perform(gesture: {
    pending: Pending;
    summary?: string;
    next(
      failed: () => StudioError | undefined,
    ): Promise<EditCommand[] | "commit" | "cancel">;
  }): Promise<EditResult> {
    const { client, document } = this;
    const { pending } = gesture;
    let task: Task | undefined;
    let epoch: string | undefined;
    const lost = () => {
      if (!task) return undefined;
      // The IDs of an earlier server run may have been given out again.
      const server = client.state;
      const known =
        server?.epoch === epoch && server?.tasks.find((t) => t.id === task!.id);
      if (!known) return interrupted();
      if (isActive(known)) return undefined;
      const { reason } = known;
      return changedOutside.has(reason ?? "")
        ? conflict()
        : new StudioError("task_closed", "This edit was ended.", { reason });
    };
    let file: DraftFile | undefined;
    let base = pending.base;
    try {
      for (;;) {
        const next = await gesture.next(lost);
        if (next === "cancel") {
          if (task) await client.call("task.rollback", { task: task.id });
          return { revision: base, nodes: [] };
        }
        if (next === "commit") break;
        if (!task) {
          const leases = await this.acquire();
          const saved = client.state!.documents[document].revision;
          if (saved !== base && !this.links.path(base, saved)) {
            const shown = this.models.get(saved);
            throw shown?.diagnostics.length
              ? new StudioError(
                  "edit_rejected",
                  "Fix the syntax errors in this file before editing.",
                )
              : conflict();
          }
          const begun = await client.call("task.begin", {
            summary: gesture.summary ?? summarize(next),
            targets: [{ document }],
            operations: [...OPERATIONS],
            leases,
          });
          await client.reached(begun.seq);
          task = begun.task;
          epoch = client.state?.epoch;
          base = saved;
        }
        const names = this.links.path(pending.base, base)!;
        const edits = next.map((command) => {
          const edit = translated(command, names);
          if (!edit)
            throw new StudioError(
              "edit_rejected",
              "This component no longer exists.",
            );
          return { document, revision: base, ...edit };
        });
        const applied = await client.call("task.batch", {
          task: task.id,
          edits,
          fromBase: true,
        });
        file = applied.files[0];
        this.remember({ ...file, diagnostics: [] });
        this.links.add(base, file.revision, file.nodes);
        // A newer position may be waiting already.
        if (pending.commands === next) {
          pending.result = file.revision;
          pending.seq = applied.seq;
        }
        this.prune();
        await client.reached(applied.seq);
        this.sync();
      }
      if (!task || !file) return { revision: base, nodes: [] };
      const { task: shown } = await client.call("task.preview", {
        task: task.id,
      });
      const { step } = shown;
      const done = await client.call("task.commit", { task: task.id, step });
      await client.reached(done.seq);
      return { revision: file.revision, nodes: file.nodes };
    } catch (e) {
      const cause = lost();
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
    }
  }

  private async travel(
    op: "history.undo" | "history.redo",
  ): Promise<EditResult> {
    this.conflict = this.error = null;
    return this.enqueue(async () => {
      const { client, document } = this;
      const step = async (documents: string[]) =>
        client.call(op, { document, leases: await this.acquire(documents) });
      const done = await step([document]).catch((e) => {
        // The step also changed other files.
        const { documents } = e instanceof StudioError ? e.details : {};
        if (e.code !== "lease_required" || !Array.isArray(documents)) throw e;
        return step([...new Set([document, ...documents])]);
      });
      await client.reached(done.seq);
      this.sync();
      return {
        revision: client.state!.documents[document].revision,
        nodes: [],
      };
    });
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
    if (leases.length)
      await this.client
        .call("lease.release", { leases })
        .then(({ seq }) => this.client.reached(seq))
        // The lease is gone already, or it expires.
        .catch(() => {});
  }

  /** Rolls back what this session left open before a reload. */
  private async abandon() {
    const { client, document } = this;
    for (const task of client.state!.tasks)
      if (
        isActive(task) &&
        task.actor === client.session &&
        task.attached.includes(document)
      )
        await client
          .call("task.rollback", { task: task.id })
          .then(({ seq }) => client.reached(seq))
          .catch(() => {});
    const lease = client.state!.leases[document];
    if (lease?.owner === client.session)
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
    }
    this.interrupt();
    if (!this.client.state!.documents[this.document]) {
      // The server restarted and forgot the document. Its ID stays the same.
      if (message.type === "status" && message.status === "ready")
        this.client
          .call("document.open", { path: this.path })
          .catch((e) => this.fail(e));
      if (this.state) this.notify();
      return;
    }
    if (this.state) this.sync();
  }

  private remember(shown: Shown) {
    this.models.delete(shown.revision);
    this.models.set(shown.revision, shown);
    if (this.models.size > MODEL_LIMIT)
      this.models.delete(this.models.keys().next().value!);
  }

  /** Brings the state in line with the server, and fetches the model if it is not known. */
  private sync() {
    const current = working(this.client.state!, this.document);
    if (current && !this.models.has(current.revision)) void this.fetch();
    this.prune();
    this.notify();
  }

  private async fetch() {
    if (this.fetching) return;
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

  private drop(pending: Pending) {
    this.pending = this.pending.filter((p) => p !== pending);
    this.notify();
  }

  /** Forgets edits the screen shows by now. */
  private prune() {
    const { rendered } = this;
    const server = this.client.state;
    const current = server && working(server, this.document)?.revision;
    this.pending = this.pending.filter(({ base, result, seq }) => {
      if (!result) return true;
      // Without a renderer that tells, the model is what is shown.
      if (result === base || rendered === undefined) return false;
      // The screen shows the latest content. A later edit may have led back to this edit's base.
      if (rendered === current && server!.seq >= seq!) return false;
      return rendered === base || !this.links.path(result, rendered);
    });
  }

  private overlay(revision: string) {
    const shown = this.rendered ?? revision;
    return this.pending.flatMap(({ base, commands }) => {
      const names = this.links.path(base, shown);
      // An unknown revision may contain the edit already, because the screen can be faster than
      // the answer. Moving a node twice would be wrong, while setting a value twice is not.
      if (!names) return [];
      return commands
        .filter((c) => c.type === "set" || shown === base)
        .map((c) => translated(c, names))
        .filter((c) => c !== null);
    });
  }

  private derive(shown: Shown): EditState {
    const { client, document } = this;
    const server = client.state!;
    const entries = server.history.entries.filter((e) =>
      e.documents.some((d) => d.document === document),
    );
    const lease = server.leases[document];
    const current = working(server, document);
    const latest = this.models.get(current?.revision ?? "");
    const reports = server.diagnostics.filter(
      (r) => r.document === document && r.revision === current?.revision,
    );
    const syntax = latest?.diagnostics ?? [];
    return {
      connected: client.status === "ready",
      model: shown.model,
      revision: shown.revision,
      savedRevision:
        server.documents[document]?.revision ?? this.state.savedRevision,
      broken: syntax.length > 0,
      canUndo: entries.some((e) => !e.undone),
      canRedo: entries.some((e) => e.undone),
      lease: lease ? { ...lease, mine: lease.owner === client.session } : null,
      pendingTask: current?.task ?? null,
      busy: this.waiting > 0,
      diagnostics: [
        ...syntax.map((d) => ({ ...d, stage: "syntax" as const })),
        ...reports.flatMap((r) =>
          // The development server finds the same syntax errors.
          r.stage === "transform" && syntax.length
            ? []
            : r.diagnostics.map((d) => ({ ...d, stage: r.stage })),
        ),
      ],
      conflict: this.conflict,
      error: this.error,
      overlay: this.overlay(shown.revision),
    };
  }

  private notify() {
    const server = this.client.state;
    const current = server && working(server, this.document);
    const latest = this.models.get(current?.revision ?? "");
    // Keep the last model until the next one is there and has no syntax errors.
    const shown = latest && !latest.diagnostics.length ? latest : this.state;
    const next = this.derive({ ...shown, diagnostics: [] });
    if (JSON.stringify(next) === JSON.stringify(this.state)) return;
    this.state = next;
    for (const listener of [...this.subscribers]) listener();
  }
}

function summarize(commands: EditCommand[]) {
  const [first] = commands;
  if (commands.length > 1) return `Change ${commands.length} things`;
  switch (first?.type) {
    case "set":
      return `Set ${first.name}`;
    case "insert":
      return `Insert ${first.name}`;
    default:
      return "Move a layer";
  }
}
