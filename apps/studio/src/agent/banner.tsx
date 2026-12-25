import { ActivityDots, Button } from "@lesomnus/nox";
import { discardTask, taskPhase, type TaskWithDrafts } from "../client";
import { Glyph } from "../icons";
import {
  getSession,
  holderOf,
  notify,
  setPanel,
  useStudio,
  type Holder,
} from "../state/store";
import { RunCard, useServer } from "./task-card";

const who = ({ label }: Holder) => label;

/** Says who has the file while this page cannot edit, and how to get it back. */
export function HolderBanner() {
  const holder = useStudio(holderOf);
  const connected = useStudio((s) => s.edit.connected);
  const aside = useStudio((s) => s.panels.aside.open);
  // The task as the server has it, with its drafts.
  const task = useServer()?.tasks.find((t) => t.id === holder?.task?.id);
  if (!holder || !connected) return null;
  const phase = task && taskPhase(task);
  const { mine } = holder;
  const text =
    phase === "review"
      ? mine
        ? `${who(holder)} is done. Save or discard its changes to go on editing.`
        : `Changes by ${who(holder)} wait for review. View only.`
      : phase === "asks_scope" && mine
        ? `${who(holder)} asks for permission`
        : mine
          ? `${who(holder)} is editing. Stop to take over.`
          : `${who(holder)} is editing. View only.`;
  const waits = phase === "review" || phase === "asks_scope";
  return (
    <div className="holder-banner" role="status" data-kind={holder.kind}>
      {waits ? (
        <Glyph name="agent" size={14} />
      ) : (
        <ActivityDots className="working-dots" />
      )}
      <span>{text}</span>
      {mine && waits && !aside && (
        <Button type="button" onClick={() => setPanel("aside", { open: true })}>
          Review
        </Button>
      )}
      {mine && task && phase !== "review" && (
        <Button type="button" onClick={() => stop(task)}>
          <Glyph name="stop" size={12} />
          Stop
        </Button>
      )}
    </div>
  );
}
const stop = (task: TaskWithDrafts) =>
  discardTask(getSession().client, task).catch((e: Error) =>
    notify(e.message, "error"),
  );

/** New code that does not run yet, on the canvas that does not show it. */
export function CanvasRunCard() {
  const id = useStudio((s) => holderOf(s)?.task?.id);
  const task = useServer()?.tasks.find((t) => t.id === id);
  if (task?.execution !== "pending" || task.expansion) return null;
  return (
    <div className="canvas-card">
      <RunCard task={task} canvas />
    </div>
  );
}
