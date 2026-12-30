// What a person does with the tasks of AI sessions: delegate, answer, review, save or discard.
import type { StudioClient } from "./client";
import {
  OPERATIONS,
  StudioError,
  type Capability,
  type ChangeSummary,
  type LeaseGrant,
  type Params,
  type Permissions,
  type Selection,
  type Task,
} from "./protocol";
import { isActive, type ServerState } from "./state";

/** Tells AI sessions what "this" is. Publish `null` when nothing is selected. */
export async function publishSelection(
  client: StudioClient,
  selection: Params<"selection.publish">["selection"],
) {
  return (await client.call("selection.publish", { selection })).selection;
}

/**
 * What an AI session may do unless the person decides otherwise: change the selected component,
 * or the whole file without one, and import from React and Nox.
 */
export function defaultScope(
  selection: Pick<Selection, "document" | "component">,
): Permissions {
  const { document, component } = selection;
  return {
    targets: [component ? { document, components: [component] } : { document }],
    operations: [...OPERATIONS],
    code: ["jsx", "logic"],
    imports: ["react", "@lesomnus/nox"],
  };
}

async function acquire(client: StudioClient, documents: string[]) {
  const { leases } = await client.call("lease.acquire", { documents });
  return leases.map(({ document, token }): LeaseGrant => ({ document, token }));
}

export type Delegation = {
  /** What the person asked for. Its start becomes the name of the history entry. */
  summary: string;
  /** What the page knows about it and the person did not write. */
  context?: string;
  /** The AI session, from `startChat` or `aiSessions`. */
  actor: string;
  scope: Permissions;
  /** Whether the person saves the result, not the AI session. Default: true. */
  review?: boolean;
};

/**
 * Hands files to an AI session. Open edits of this session on them are saved first. Fails with
 * `review_first` if an earlier task on one of them still needs an answer from this person.
 */
export async function delegateTask(
  client: StudioClient,
  { summary, context, actor, scope, review = true }: Delegation,
) {
  const documents = [...new Set(scope.targets.map((t) => t.document))];
  const find = () =>
    client.state?.tasks.find(
      (t) =>
        isActive(t) &&
        t.by.kind === "ai" &&
        t.approver === client.session &&
        t.attached.some((d) => documents.includes(d)),
    );
  // One that was saved or discarded a moment ago is not in the way. It can have been the agent that
  // discarded it, for another message in place of the last one, so the server is asked how far it is.
  if (find()) {
    await client.call("document.read", { document: documents[0] });
    await client.caughtUp();
  }
  const earlier = find();
  if (earlier)
    throw new StudioError(
      "review_first",
      `Save or discard “${earlier.summary}” first.`,
      { task: earlier.id },
    );
  const leases = await acquire(client, documents);
  // It is one line in the history, and the AI session gets all of it.
  const line = shorten(summary);
  const begun = await client.call("task.begin", {
    summary: line,
    ...(line !== summary.trim() && { request: summary.trim() }),
    context,
    actor,
    ...scope,
    review,
    leases,
  });
  await client.reached(begun.seq);
  return begun.task;
}

/**
 * Asks the agent for more on the draft that waits for review. It can still be saved as it is
 * until the agent goes on with it.
 */
export async function askForMore(
  client: StudioClient,
  { id, actor }: Task,
  request: string,
  context?: string,
) {
  const params = { task: id, actor, request, context };
  const { task, seq } = await client.call("task.continue", params);
  await client.reached(seq);
  return task;
}

/** A request as one line, which is how the history names it. */
export const shorten = (text: string) => {
  const line = text.trim().replace(/\s+/g, " ");
  return line.length > 160 ? line.slice(0, 159) + "…" : line;
};

/** Grants the open scope request, and hands over new files in the same step. */
export async function approveScope(client: StudioClient, task: Task) {
  const { expansion } = task;
  if (!expansion)
    throw new StudioError("expansion_not_found", "Nothing was asked for.");
  const documents = expansion.targets
    .map((t) => t.document)
    .filter((d) => !task.attached.includes(d))
    // The AI session can hold a file that was free.
    .filter((d) => client.state?.leases[d]?.owner !== task.actor);
  const leases = documents.length ? await acquire(client, documents) : [];
  const params = { task: task.id, expansion: expansion.id, approve: true };
  return (await client.call("task.resolve", { ...params, leases })).task;
}

export async function denyScope(client: StudioClient, task: Task) {
  if (!task.expansion)
    throw new StudioError("expansion_not_found", "Nothing was asked for.");
  const params = { task: task.id, expansion: task.expansion.id };
  return (await client.call("task.resolve", { ...params, approve: false }))
    .task;
}

/**
 * What a person has to agree to by name before the code of a task runs, once each. The server
 * refuses `approveExecution` and `commitTask` without the `grant` of each.
 */
export function openGrants({ capabilities, acknowledged }: Task): Capability[] {
  const open = capabilities.filter(
    ({ grant }) => grant !== null && !acknowledged.includes(grant),
  );
  return open.filter(
    (c, at) => open.findIndex(({ grant }) => grant === c.grant) === at,
  );
}

/**
 * Lets the code of the step the person looked at run in the preview. Pass the task that was on
 * the screen, not a newer one, and what the person agreed to of its `openGrants`.
 */
export const approveExecution = (
  client: StudioClient,
  task: Task,
  acknowledge: string[] = [],
) => answerExecution(client, task, true, acknowledge);
export const denyExecution = (client: StudioClient, task: Task) =>
  answerExecution(client, task, false);

async function answerExecution(
  client: StudioClient,
  { id, step }: Task,
  approve: boolean,
  acknowledge: string[] = [],
) {
  const params = { task: id, step, approve, acknowledge };
  return (await client.call("task.execution.resolve", params)).task;
}

/**
 * Saves a submitted task as one history entry. This also allows its code to run, so it needs what
 * `approveExecution` does.
 */
export const commitTask = (
  client: StudioClient,
  { id, step }: Task,
  acknowledge: string[] = [],
) => client.call("task.commit", { task: id, step, acknowledge });

/** Discards a task, also while the AI session still works on it. The files come back. */
export const discardTask = async (client: StudioClient, { id }: Task) =>
  (await client.call("task.rollback", { task: id })).task;

/** The same with a task that another window answers for. Ask the person before. */
export const discardForeign = async (client: StudioClient, { id }: Task) =>
  (await client.call("task.rollback", { task: id, force: true })).task;

/** Answers from now on for a task whose window is closed. See `unattended`. */
export async function adoptTask(client: StudioClient, { id }: Task) {
  const { task, seq } = await client.call("task.adopt", { task: id });
  await client.reached(seq);
  return task;
}

/** Brings back what still fits of a discarded draft, to review it once more. */
export async function restoreTask(client: StudioClient, { id }: Task) {
  const { seq, ...restored } = await client.call("task.restore", { task: id });
  await client.reached(seq);
  return restored;
}

/** The content before and after an open task, for a diff. Also of one whose draft was lost. */
export const readTask = (client: StudioClient, task: string) =>
  client.call("task.read", { task });

/** The content before and after a history entry, for a diff. */
export const readHistory = async (client: StudioClient, entry: string) =>
  (await client.call("history.read", { entry })).entry;

/** What a panel should show for a task, in the order in which it needs the person. */
export type TaskPhase =
  /** The AI session waits for `approveScope` or `denyScope`. */
  | "asks_scope"
  /** Finished. Waits for `commitTask` or `discardTask`. */
  | "review"
  /** Works on. Its code does not run in the preview yet: `approveExecution`. */
  | "asks_execution"
  | "working"
  | "saved"
  | "discarded"
  | "cancelled";

export function taskPhase(task: Task): TaskPhase {
  if (task.state === "committed") return "saved";
  if (task.state === "rolled_back") return "discarded";
  if (task.state === "cancelled") return "cancelled";
  if (task.expansion) return "asks_scope";
  if (task.state === "submitted") return "review";
  return task.execution === "pending" ? "asks_execution" : "working";
}

/** Tasks of AI sessions, newest first, whether they come from a chat or an external agent. */
export const aiTasks = (state: ServerState) =>
  state.tasks.filter((task) => task.by.kind === "ai").reverse();

/** Every AI session that a person can delegate to, such as an external agent. */
export const aiSessions = (state: ServerState) =>
  Object.values(state.sessions)
    .filter((s) => s.kind === "ai")
    .map((session) => ({
      ...session,
      task: state.tasks.find((t) => isActive(t) && t.actor === session.id),
    }));

const verbs = { added: "Added", modified: "Changed", removed: "Removed" };

export type ChangeLine = {
  kind: keyof typeof verbs;
  text: string;
  /** It is about elements that can be seen. */
  layout?: boolean;
};
/** So many names of a module are in a line. */
const NAMED = 3;
/** Imports as one line, such as “useState from react, Table, Text and 2 more from @lesomnus/nox”. */
function fromAll(imports: ChangeSummary["importsAdded"]) {
  const modules = new Map<string, string[]>();
  for (const { module, name } of imports)
    modules.set(module, [...(modules.get(module) ?? []), name]);
  return [...modules]
    .map(([module, names]) => {
      // One more is as short as its name.
      const some = names.length > NAMED + 1 ? names.slice(0, NAMED) : names;
      const rest = names.length - some.length;
      const all = rest ? [...some, `${rest} more`] : some;
      const last = all.length > 1 ? ` and ${all.at(-1)}` : all[0];
      return `${all.slice(0, -1).join(", ")}${last} from ${module}`;
    })
    .join("; ");
}

/** What changed, in lines such as "Added ProfileCard.toggleFollow". */
export function changeLines({
  symbolsChanged,
  importsAdded,
  importsRemoved,
}: ChangeSummary): ChangeLine[] {
  const symbol = (name: string) =>
    name.endsWith(".jsx") ? `the layout of ${name.slice(0, -4)}` : name;
  return [
    ...symbolsChanged.map((s) => ({
      kind: s.change,
      text: `${verbs[s.change]} ${symbol(s.name)}`,
      ...(s.name.endsWith(".jsx") && { layout: true }),
    })),
    ...(importsAdded.length
      ? [{ kind: "added" as const, text: `Imported ${fromAll(importsAdded)}` }]
      : []),
    ...(importsRemoved.length
      ? [
          {
            kind: "removed" as const,
            text: `No longer imports ${fromAll(importsRemoved)}`,
          },
        ]
      : []),
  ];
}
/** The same lines as plain text. */
export const describeChanges = (change: ChangeSummary) =>
  changeLines(change).map((line) => line.text);
