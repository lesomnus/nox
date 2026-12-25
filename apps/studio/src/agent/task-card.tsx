import { useState, type ReactNode } from "react";
import { ActivityDots, Button } from "@lesomnus/nox";
import {
  approveExecution,
  approveScope,
  commitTask,
  denyExecution,
  denyScope,
  discardTask,
  readTask,
  taskPhase,
  type HistoryEntry,
  type ServerState,
  type TaskWithDrafts,
} from "../client";
import { useServerState } from "../client/react";
import { speakerOf } from "../state/speaker";
import { Glyph } from "../icons";
import { getSession, nameOf, travel } from "../state/store";
import { Changes } from "./changes";
import { endOf, kindsOf, placesOf } from "./words";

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

/** Everything a person can see and decide about a task of an AI session. */
export function TaskCard({
  task,
  note = false,
}: {
  task: TaskWithDrafts;
  /** Show what the agent said, if nothing else does. */
  note?: boolean;
}) {
  const state = useServer();
  const phase = taskPhase(task);
  const mine = isMine(task);
  if (phase === "saved") return <Saved task={task} />;
  if (phase === "discarded" || phase === "cancelled")
    return <p className="card-line">{endOf(task)}</p>;
  const files = task.changes.map((changes) => ({
    path: pathIn(state)(changes.document) ?? changes.file,
    changes,
  }));
  const review = phase === "review";
  const asks = phase === "asks_scope";
  return (
    <>
      {asks ? <ScopeRequest task={task} /> : <RunCard task={task} />}
      {/* The steps above tell it while the agent works, unless there are none. */}
      {(review || (files.length > 0 && (asks || note))) && (
        <Card
          icon={
            review ? (
              <Glyph name="check" size={14} />
            ) : (
              <ActivityDots className="working-dots" />
            )
          }
          title={review ? "Ready for you to review" : "Changes so far"}
          tone={review ? "done" : undefined}
        >
          {note && task.note && <p>{task.note}</p>}
          <Changes
            files={files}
            version={task.step}
            read={async () =>
              (await readTask(getSession().client, task.id)).files.map(
                ({ path, baseSource, source }) => ({
                  path,
                  before: baseSource,
                  after: source,
                }),
              )
            }
          />
          {review && mine && (
            <Actions>
              {(act) => (
                <>
                  <Button
                    type="button"
                    variant="solid"
                    // The first question is whether the code may run.
                    className={
                      task.execution === "pending" ? undefined : "primary"
                    }
                    disabled={task.execution === "denied"}
                    title={
                      task.execution === "denied"
                        ? "Saved code runs. Allow it above first."
                        : undefined
                    }
                    onClick={act(() => commitTask(getSession().client, task))}
                  >
                    Save
                  </Button>
                  <Button
                    type="button"
                    onClick={act(() => discardTask(getSession().client, task))}
                  >
                    Discard
                  </Button>
                </>
              )}
            </Actions>
          )}
          {review && !mine && <Elsewhere />}
        </Card>
      )}
    </>
  );
}

const Elsewhere = () => (
  <p className="card-hint">Only the window that asked for this can answer.</p>
);

/** Asks before new code runs, and says that it does not run yet. */
export function RunCard({
  task,
  canvas = false,
}: {
  task: TaskWithDrafts;
  canvas?: boolean;
}) {
  const state = useServer();
  const { execution } = task;
  if (execution !== "pending" && execution !== "denied") return null;
  const icon = <Glyph name="play" size={14} />;
  const client = () => getSession().client;
  if (state?.policy.execution === "never")
    return (
      <Card icon={icon} title="This code runs after you save it">
        <p>
          Studio is set up not to run code from an agent before that. The canvas
          shows the version without it.
        </p>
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
        {!canvas &&
          !denied &&
          " It runs with the screen, where it can use the network but not the edit server. Look at it if you are not sure."}
      </p>
      {isMine(task) ? (
        <Actions>
          {(act) => (
            <>
              <Button
                type="button"
                variant="solid"
                className={denied ? undefined : "primary"}
                onClick={act(() => approveExecution(client(), task))}
              >
                Run code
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
        <Elsewhere />
      )}
    </Card>
  );
}

/** What the agent asks for beyond its scope. */
function ScopeRequest({ task }: { task: TaskWithDrafts }) {
  const state = useServer();
  const expansion = task.expansion!;
  const kinds = kindsOf(expansion);
  const places = placesOf(expansion, pathIn(state));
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
        <Elsewhere />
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
      {entry && <TravelButton entry={entry} />}
    </div>
  );
}

/** Undoes or redoes everything one request did. */
export function TravelButton({ entry }: { entry: HistoryEntry }) {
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
    </Button>
  );
}
