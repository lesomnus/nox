import { useState, type ReactNode } from "react";
import { ActivityDots, Button } from "@lesomnus/nox";
import {
  aiTasks,
  approveExecution,
  approveScope,
  commitTask,
  denyExecution,
  denyScope,
  discardForeign,
  discardTask,
  isActive,
  readTask,
  taskPhase,
  type HistoryEntry,
  type ServerState,
  type TaskWithDrafts,
} from "../client";
import { useServerState } from "../client/react";
import { speakerOf } from "../state/speaker";
import { Glyph } from "../icons";
import { reveal } from "../canvas/view";
import { useDraftLayers, useMarks, useRuleWords } from "../state/marks";
import { wordsOf } from "./change-words";
import {
  getSession,
  holderOf,
  nameOf,
  selectAll,
  settleEdits,
  travel,
  useStudio,
} from "../state/store";
import { goTo, pathsOf, retryTask, takeOver, useAssistant } from "./state";
import { DiffDialog } from "./diff-view";
import { Changes, useTexts } from "./changes";
import { Markdown } from "./markdown";
import { isLost, LostActions } from "./lost";
import { agreedTo, asksFor, Reach, TICK_FIRST, useUnanswered } from "./reach";
import { asksToSave, isNothing, SaveButton, TypeErrors } from "./type-errors";
import { beyond, endOf, kindsOf, placesOf } from "./words";

export const useServer = () => useServerState(getSession().client);
export const pathIn = (state: ServerState | undefined) => (document: string) =>
  state?.documents[document]?.path;

/** Buttons whose requests can fail, with the reason under them. */
export function Actions({ children }: { children: (act: Act) => ReactNode }) {
  const [problem, setProblem] = useState("");
  const act: Act = (run) => async () => {
    setProblem("");
    try {
      await run();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <>
      <div className="card-actions">{children(act)}</div>
      {problem && (
        <p className="card-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
type Act = (run: () => Promise<unknown> | undefined) => () => Promise<void>;

export function Card({
  icon,
  title,
  tone,
  children,
}: {
  icon: ReactNode;
  title: string;
  tone?: "ask" | "done";
  children?: ReactNode;
}) {
  return (
    <section className="task-card" data-tone={tone} aria-label={title}>
      <h3>
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Whether this page handed the task over, so that it answers for it. */
export const isMine = (task: TaskWithDrafts) =>
  task.approver === getSession().client.session;

/** What became of a task so far. What the person has to decide is in the `Dock`. */
/** Whether a task ended before it changed anything, which its card has no words for. */
export const leftNothing = (task: TaskWithDrafts) =>
  taskPhase(task) === "discarded" && !task.changes.length;

export function TaskCard({
  task,
  note = false,
  answered = false,
}: {
  task: TaskWithDrafts;
  /** Show what the agent said, if nothing else does. */
  note?: boolean;
  /** The agent only said something, and drafted nothing that could be lost. */
  answered?: boolean;
}) {
  const state = useServer();
  const show = useShowChanges(task);
  const words = useRuleWords(task);
  const layers = useDraftLayers(task);
  const phase = taskPhase(task);
  if (phase === "saved") return <Saved task={task} />;
  if (task.reason === "answered")
    return note ? (
      <div role="status">
        <Markdown text={task.note ?? ""} />
      </div>
    ) : null;
  if (phase === "discarded" || phase === "cancelled") {
    return answered || leftNothing(task) ? null : <Ended task={task} />;
  }
  const drawn = task.execution !== "pending" && task.execution !== "denied";
  const files = task.changes.map((changes) => {
    const path = pathIn(state)(changes.document) ?? changes.file;
    // The canvas has an earlier version while the code may not run.
    const now = drawn ? layers.get(path) : undefined;
    return {
      ...{ path, changes, words: words.get(path) },
      layers: now && wordsOf(now.changes, now.before, now.after),
    };
  });
  const review = phase === "review";
  const asks = phase === "asks_scope";
  // The steps above tell it while the agent works, unless there are none.
  if (!review && !(files.length > 0 && (asks || note)))
    return isMine(task) ? null : <Foreign task={task} />;
  return (
    <Card
      icon={
        review ? (
          <Glyph name="pencil" size={14} />
        ) : (
          <ActivityDots className="working-dots" />
        )
      }
      title={review ? "Changes in this draft" : "Changes so far"}
    >
      {note && task.note && <Markdown text={task.note} />}
      <Changes
        files={files}
        version={task.step}
        show={show}
        read={() => textsOf(task)}
        drawn={drawn}
      />
      {!isMine(task) && (
        <>
          <TypeErrors task={task} read={() => textsOf(task)} />
          <Foreign task={task} />
        </>
      )}
    </Card>
  );
}

export const textsOf = async (task: TaskWithDrafts) =>
  (await readTask(getSession().client, task.id)).files.map(
    ({ path, baseSource, source }) => ({
      path,
      before: baseSource,
      after: source,
    }),
  );

/** Selects every layer that an open task changed, if its file is on the canvas. */
function useShowChanges(task: TaskWithDrafts) {
  const marks = useMarks();
  const open = useStudio((s) => s.model.file);
  const shown = useStudio((s) => holderOf(s)?.task?.id === task.id);
  return (path: string) => {
    if (!shown || path !== open || !marks.size) return undefined;
    return () => {
      const ids = [...marks.keys()];
      selectAll(ids);
      reveal(ids.at(-1)!);
    };
  };
}

function Ended({ task }: { task: TaskWithDrafts }) {
  const available = useAssistant((s) => !!s.status?.available || !!s.external);
  const again = task.reason === "external_change" && isMine(task) && available;
  const lost = isLost(task) && isMine(task);
  return (
    <div className="card-line" data-tone={again || lost ? "ask" : undefined}>
      <span>{endOf(task)}</span>
      {lost && <LostActions task={task} />}
      {again && (
        <Button
          type="button"
          variant="outline"
          className="travel"
          title={
            yoursOf(task)
              ? `Sends the same request again. The ${yoursOf(task)} are not part of it.`
              : "Send the same request again, about the file as it is now"
          }
          onClick={() => retryTask(task)}
        >
          <Glyph name="repeat" size={14} />
          Try again on the new version
        </Button>
      )}
    </div>
  );
}

/** What waits for the person, always in sight above the request. */
export function Dock() {
  const server = useServer();
  const tasks = server ? aiTasks(server) : [];
  const waiting = tasks.filter(
    (t) =>
      isActive(t) &&
      isMine(t) &&
      (t.expansion || t.state === "submitted" || needsRun(t)),
  );
  if (!waiting.length) return null;
  return (
    <div className="dock">
      {waiting.map((task) => (
        <Decision key={task.id} task={task} several={waiting.length > 1} />
      ))}
    </div>
  );
}
/** Ends what the agent does. It says so at once, although the agent needs a moment. */
export function StopButton({
  asks,
  stopping,
  ...button
}: {
  /** The agent waits for a permission. */
  asks: boolean;
  stopping: boolean;
  onClick: () => unknown;
  variant?: "solid";
  className?: string;
}) {
  return (
    <Button
      type="button"
      title={stopTitle(asks)}
      disabled={stopping}
      {...button}
    >
      <Glyph name="stop" size={12} />
      {stopping ? "Stopping…" : "Stop"}
    </Button>
  );
}
/** An agent that waits for a permission is stopped without a loss. */
const stopTitle = (asks: boolean) =>
  asks
    ? "Stop without an answer. What the agent did so far stays for you to review."
    : "Stop and discard this draft";
export const needsRun = ({ execution }: TaskWithDrafts) =>
  execution === "pending" || execution === "denied";
/** Whether a draft has a question that has to be answered before it is saved. */
export const isAsking = (task: TaskWithDrafts) =>
  needsRun(task) || asksFor(task).length > 0;

function Decision({
  task,
  several,
}: {
  task: TaskWithDrafts;
  /** Another one waits as well, so that of another screen takes a line only. */
  several: boolean;
}) {
  const [wanted, setWanted] = useState(false);
  // The agent can go on with a draft that it finished before, and that one is not the last then.
  const works = useStudio((s) => s.agentTask === task.id);
  const file = useStudio((s) => s.model.file);
  if (task.expansion) return <ScopeRequest task={task} />;
  const review = task.state === "submitted" && !works;
  const paths = pathsOf(task);
  const away = !paths.includes(file) && paths[0];
  const go = away && (
    <Button type="button" onClick={() => goTo(away)}>
      Go to {screenOf(away)}
    </Button>
  );
  if (review && several && away && !wanted)
    return (
      <section
        className="review-bar"
        data-line=""
        aria-label="Ready for you to review"
      >
        <strong title={countOf(task)}>{countOf(task)}</strong>
        {go}
        <Button
          type="button"
          className="icon-button"
          aria-label="Show what to decide"
          onClick={() => setWanted(true)}
        >
          <Glyph name="down" size={14} />
        </Button>
      </section>
    );
  return (
    <>
      <RunCard task={task} />
      {review && (
        <section className="review-bar" aria-label="Ready for you to review">
          <TypeErrors task={task} read={() => textsOf(task)} />
          <div className="review-what">
            <strong>
              <Glyph name={asksToSave(task) ? "pencil" : "check"} size={14} />
              {isNothing(task) ? "Nothing left to save" : countOf(task)}
            </strong>
            <small>
              {isNothing(task)
                ? "Every change was taken back, so the file stays as it is. Undo brings the last one back. "
                : task.rebased > 0
                  ? "Moved to the version that was saved outside Studio. "
                  : "Not saved to the file yet. "}
              {isNothing(task)
                ? ""
                : yoursOf(task)
                  ? `Includes ${yoursOf(task)}.`
                  : !needsRun(task) &&
                    paths.includes(file) &&
                    "You can change it by hand, too."}
            </small>
          </div>
          {go}
          <Decide task={task} />
        </section>
      )}
    </>
  );
}
/** How a screen is called where only its name matters. */
export const screenOf = (path: string) => nameOf(path).replace(/\.[jt]sx$/, "");
/** So many files have their names in a line. */
const NAMED = 3;
/** How much a task changed, in a few words. */
export function countOf({ changes }: TaskWithDrafts) {
  const files = [...new Set(changes.map((c) => nameOf(c.file)))];
  const more = files.length - NAMED;
  const names = files.slice(0, NAMED).join(", ");
  return `Draft in ${names}${more > 0 ? ` and ${more} more` : ""}`;
}

/** Saves or discards a finished draft. */
export function Decide({ task }: { task: TaskWithDrafts }) {
  const { execution } = task;
  const unanswered = useUnanswered(task);
  return (
    <Actions>
      {(act) => (
        <>
          <SaveButton
            task={task}
            // The first question is whether the code may run.
            primary={execution !== "pending"}
            disabled={execution === "denied" || unanswered}
            title={
              execution === "denied"
                ? "Saved code runs. Allow it first."
                : unanswered
                  ? `Saved code runs. ${TICK_FIRST}.`
                  : undefined
            }
            save={act(() => saveDraft(task))}
          />
          <Button
            type="button"
            title={
              yoursOf(task)
                ? `Discards the ${yoursOf(task)} as well`
                : undefined
            }
            onClick={act(() => discardTask(getSession().client, task))}
          >
            Discard
          </Button>
        </>
      )}
    </Actions>
  );
}

/** Saves the draft as it is once the edits by hand have arrived in it. */
export async function saveDraft({ id }: TaskWithDrafts) {
  const { client } = getSession();
  await settleEdits();
  const task = client.state?.tasks.find((t) => t.id === id);
  if (!task || !isActive(task)) return;
  if (isNothing(task)) await discardTask(client, task);
  else await commitTask(client, task, agreedTo(task));
}
/** Says what became of what the person changed in the draft. */
export function yoursOf({ byHand }: TaskWithDrafts) {
  const { length } = byHand.done;
  return length ? `${length} ${length === 1 ? "edit" : "edits"} by you` : "";
}

/**
 * What this window can do with a task that another one answers for. Nobody has to wait for a window
 * that is closed, and nobody is locked out by one that is not.
 */
export function ForeignActions({ task }: { task: TaskWithDrafts }) {
  const [sure, setSure] = useState(false);
  const { client } = getSession();
  if (sure)
    return (
      <Actions>
        {(act) => (
          <>
            <span className="foreign-sure" role="alert">
              Discard it for everybody?
            </span>
            <Button
              type="button"
              variant="solid"
              autoFocus
              onClick={act(() => discardForeign(client, task))}
            >
              Discard the draft
            </Button>
            <Button type="button" onClick={() => setSure(false)}>
              Keep it
            </Button>
          </>
        )}
      </Actions>
    );
  return (
    <Actions>
      {(act) => (
        <>
          {task.unattended && (
            <Button
              type="button"
              variant="solid"
              className="primary"
              title="From now on this window decides about the draft"
              onClick={act(() => takeOver(task))}
            >
              Take over this draft
            </Button>
          )}
          <Button type="button" onClick={() => setSure(true)}>
            Discard…
          </Button>
        </>
      )}
    </Actions>
  );
}
export function Foreign({ task }: { task: TaskWithDrafts }) {
  return (
    <div className="foreign" role="group" aria-label="Draft of another window">
      <p className="card-hint">
        {task.unattended
          ? "The window that asked for this is closed. Take the draft over to go on with it."
          : "Only the window that asked for this can answer."}
      </p>
      <ForeignActions task={task} />
    </div>
  );
}

/** Asks before new code runs, and says that it does not run yet. */
export function RunCard({ task }: { task: TaskWithDrafts }) {
  const state = useServer();
  const { execution } = task;
  const [reading, setReading] = useState(false);
  const code = useTexts(reading, task.step, () => textsOf(task));
  const unanswered = useUnanswered(task);
  const mine = isMine(task);
  const policy = state?.policy.execution;
  const trusted = policy === "trusted-session" && task.capabilities.length > 0;
  if (!isAsking(task) && !(trusted && task.state === "submitted")) return null;
  const icon = <Glyph name="play" size={14} />;
  const client = () => getSession().client;
  const reach = <Reach task={task} answer={mine} />;
  // It runs already, and what is left is to say what it does.
  if (!needsRun(task))
    return (
      <Card
        icon={icon}
        title={trusted ? "What the new code does" : "Before you save this"}
        tone={trusted ? undefined : "ask"}
      >
        {reach}
      </Card>
    );
  if (policy === "never")
    return (
      <Card icon={icon} title="This code runs after you save it">
        <p>
          Studio is set up not to run code from an agent before that. The canvas
          shows the version without it.
        </p>
        {reach}
      </Card>
    );
  const denied = execution === "denied";
  return (
    <Card
      icon={icon}
      title={
        denied ? "You did not run this code" : "Run this code to preview it"
      }
      tone={denied ? undefined : "ask"}
    >
      <p>
        {denied
          ? "The canvas shows the version without it. Run it after all, or discard the changes."
          : `${speakerOf(task.by.label)} wrote new code. Until you run it, the canvas shows the version without it.`}
        {!denied &&
          " It runs with the screen, and has no access to the edit server."}
      </p>
      {reach}
      {mine ? (
        <Actions>
          {(act) => (
            <>
              <Button
                type="button"
                variant="solid"
                className={denied ? undefined : "primary"}
                disabled={unanswered}
                title={unanswered ? `${TICK_FIRST}.` : undefined}
                onClick={act(() =>
                  approveExecution(client(), task, agreedTo(task)),
                )}
              >
                Run code
              </Button>
              <Button type="button" onClick={() => setReading(true)}>
                Read it first
              </Button>
              {!denied && (
                <Button
                  type="button"
                  onClick={act(() => denyExecution(client(), task))}
                >
                  Don't run
                </Button>
              )}
            </>
          )}
        </Actions>
      ) : (
        <Foreign task={task} />
      )}
      <DiffDialog open={reading} onClose={() => setReading(false)} {...code} />
    </Card>
  );
}

/** What the agent asks for beyond its scope. */
export function ScopeRequest({ task }: { task: TaskWithDrafts }) {
  const state = useServer();
  const expansion = task.expansion!;
  const more = beyond(expansion, task);
  const kinds = kindsOf(more);
  const places = placesOf(more, pathIn(state));
  return (
    <Card
      icon={<Glyph name="lock" size={14} />}
      title={`${speakerOf(task.by.label)} asks for more`}
      tone="ask"
    >
      <blockquote>{expansion.reason}</blockquote>
      <ul className="scope-list">
        {places.map(({ path, file, parts }) => (
          <li key={path} title={path}>
            <Glyph name="add" size={14} />
            <span>
              Change <b>{file}</b>
              <small>{parts}</small>
            </span>
          </li>
        ))}
        {kinds.map((kind) => (
          <li key={kind}>
            <Glyph name="add" size={14} />
            <span>{kind}</span>
          </li>
        ))}
      </ul>
      {isMine(task) ? (
        <Actions>
          {(act) => (
            <>
              <Button
                type="button"
                variant="solid"
                className="primary"
                onClick={act(() => approveScope(getSession().client, task))}
              >
                Allow
              </Button>
              <Button
                type="button"
                onClick={act(() => denyScope(getSession().client, task))}
              >
                Refuse
              </Button>
            </>
          )}
        </Actions>
      ) : (
        <Foreign task={task} />
      )}
    </Card>
  );
}

function Saved({ task }: { task: TaskWithDrafts }) {
  const history = useServer()?.history;
  const entry = history?.entries.find((e) => e.task === task.id);
  const files = [...new Set(task.changes.map((c) => nameOf(c.file)))];
  return (
    <div className="card-line" data-tone="saved">
      <Glyph name="check" size={14} />
      <span>
        {entry?.undone ? "Undone in" : "Saved to"} {files.join(", ")}
      </span>
      {entry && <TravelButton entry={entry} change />}
    </div>
  );
}

/** Undoes or redoes everything one request did. */
export function TravelButton({
  entry,
  change = false,
}: {
  entry: HistoryEntry;
  /** Say what is undone, where no list of changes is around. */
  change?: boolean;
}) {
  return (
    <Button
      type="button"
      className="travel"
      onClick={(e) => {
        e.stopPropagation();
        return travel(entry);
      }}
    >
      <Glyph name={entry.undone ? "redo" : "undo"} size={14} />
      {entry.undone ? "Redo" : "Undo"}
      {change && " this change"}
    </Button>
  );
}
