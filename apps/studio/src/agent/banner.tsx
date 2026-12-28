import { ActivityDots, Button } from "@lesomnus/nox";
import { taskPhase, type TaskWithDrafts } from "../client";
import { Glyph } from "../icons";
import {
  holderOf,
  lockedBy as whyLocked,
  notify,
  useStudio,
  type Holder,
} from "../state/store";
import { toggleMarks, useMarks, useMarksShown } from "../state/marks";
import { showAssistant, stopWork, useAskShows } from "./state";
import {
  countOf,
  Decide,
  ForeignActions,
  StopButton,
  useServer,
  yoursOf,
} from "./task-card";

const who = ({ label }: Holder) => label;

/** Says who has the file while this page cannot edit, and how to get it back. */
export function HolderBanner() {
  const holder = useStudio(holderOf);
  const lockedBy = useStudio(whyLocked);
  const views = useStudio((s) => s.heldLong);
  const connected = useStudio((s) => s.edit.connected);
  const aside = useStudio((s) => s.panels.aside.open);
  const agentTask = useStudio((s) => s.agentTask);
  const stopping = useStudio((s) => !!s.agentStopping);
  // The task as the server has it, with its drafts.
  const task = useServer()?.tasks.find((t) => t.id === holder?.task?.id);
  const asked = useAskShows(holder?.task?.id);
  if (!holder || !connected || asked) return null;
  // The agent can go on with a draft that it finished before.
  const works = !!task && task.id === agentTask;
  const phase =
    works && taskPhase(task) === "review" ? "working" : task && taskPhase(task);
  const { mine } = holder;
  const pending = task?.execution === "pending" && phase !== "asks_scope";
  const text = task?.unattended
    ? phase === "review"
      ? `A draft of ${who(holder)} waits, and its window is closed.`
      : `${who(holder)} is at work for a window that is closed.`
    : phase === "review"
      ? `Changes by ${who(holder)} wait for review. View only.`
      : pending
        ? mine
          ? "New code waits for you"
          : `New code by ${who(holder)} waits for the window that asked. View only.`
        : phase === "asks_scope" && mine
          ? `${who(holder)} waits for your permission`
          : mine
            ? `${who(holder)} is working. You can edit when it is done.`
            : `${who(holder)} is editing.${views ? " View only." : ""}`;
  if (phase === "review" && mine && task)
    return (
      <div
        className="holder-banner review-banner"
        role="group"
        aria-label="Draft on the canvas"
        title={
          lockedBy ??
          "Edits by hand go into this draft. Save keeps all of it, and Discard takes all of it back."
        }
        data-kind={holder.kind}
      >
        <Glyph name="agent" size={14} />
        <span>
          {pending
            ? "New code waits for you"
            : task.execution === "denied"
              ? "Shown without its new code"
              : [
                  countOf(task),
                  yoursOf(task),
                  task.rebased > 0 && "on the version saved outside",
                ]
                  .filter(Boolean)
                  .join(" · ")}
        </span>
        {pending ? (
          <Button type="button" className="primary" onClick={showAssistant}>
            Review code
          </Button>
        ) : (
          <>
            {!aside && (
              <Button type="button" onClick={showAssistant}>
                Open chat
              </Button>
            )}
            <Decide task={task} />
            <MarksToggle />
          </>
        )}
      </div>
    );
  const waits = phase === "review" || phase === "asks_scope" || pending;
  return (
    <div className="holder-banner" role="status" data-kind={holder.kind}>
      {waits ? (
        <Glyph name="agent" size={14} />
      ) : (
        <ActivityDots className="working-dots" />
      )}
      <span>{text}</span>
      {mine && waits && !aside && (
        <Button type="button" onClick={showAssistant}>
          Review
        </Button>
      )}
      {!mine && task && holder.kind === "ai" && <ForeignActions task={task} />}
      {mine && task && phase !== "review" && (
        <StopButton
          asks={!!task.expansion}
          stopping={works && stopping}
          onClick={() => stop(task)}
        />
      )}
    </div>
  );
}
export function MarksToggle() {
  const shown = useMarksShown();
  if (!useMarks().size) return null;
  const label = shown ? "Hide marks" : "Show marks";
  return (
    <Button
      type="button"
      className="icon-button"
      aria-label={label}
      title={`${label} on what changed`}
      onClick={toggleMarks}
    >
      <Glyph name={shown ? "eye" : "eyeOff"} size={14} />
    </Button>
  );
}
const stop = (task: TaskWithDrafts) =>
  stopWork(task).catch((e: Error) => notify(e.message, "error"));

/** The mark of the assistant, with a dot while something there waits for this person. */
export function AssistantIcon() {
  const holder = useStudio(holderOf);
  const task = useServer()?.tasks.find((t) => t.id === holder?.task?.id);
  const waits =
    holder?.mine &&
    task &&
    (task.expansion ||
      task.state === "submitted" ||
      task.execution === "pending");
  return (
    <span className="assistant-icon" data-waits={waits ? "" : undefined}>
      <Glyph name="agent" size={14} />
    </span>
  );
}
