import type { ServerState } from "../client";
import { useDisconnected } from "../toolbar/connection";
import { speakerOf } from "../state/speaker";
import {
  getSession,
  holderOf,
  isReviewing,
  lockedBy,
  useStudio,
} from "../state/store";

/** Who may change a file, seen from this page. */
export function leaseOf(state: ServerState, document: string) {
  const lease = state.leases[document];
  if (!lease) return { who: "free" as const, text: "Free to edit" };
  if (lease.owner === getSession().client.session)
    return { who: "me" as const, text: "You are editing" };
  const owner = state.sessions[lease.owner];
  return {
    who: owner?.kind === "ai" ? ("ai" as const) : ("other" as const),
    text: `${speakerOf(owner?.label ?? "Somebody")} is editing`,
  };
}

/** Whether this page can edit the open file, for the toolbar. */
export function EditorBadge() {
  const holder = useStudio(holderOf);
  const reviewing = useStudio(isReviewing);
  const why = useStudio(lockedBy);
  const views = useStudio((s) => s.heldLong);
  const lost = useDisconnected();
  const deleted = useStudio((s) => s.edit.deleted);
  if (deleted && !lost)
    return (
      <span
        className="editor-badge"
        data-who="lost"
        title="The file is not there any more. Editing continues when it is back."
      >
        <span>File deleted</span>
      </span>
    );
  if (lost)
    return (
      <span className="editor-badge" data-who="lost">
        <span>Disconnected</span>
      </span>
    );
  const who = !holder ? "me" : holder.kind === "ai" ? "ai" : "other";
  const text = !holder
    ? "You can edit"
    : reviewing
      ? "Editing a draft"
      : holder.kind === "ai"
        ? holder.task?.state === "submitted"
          ? "Waits for review"
          : `${holder.label} is editing`
        : views
          ? "View only"
          : // What is done now waits for its turn.
            `${holder.label} is editing`;
  return (
    <span
      className="editor-badge"
      data-who={who}
      title={
        why ??
        (reviewing
          ? "Your edits go into the draft. Save keeps all of it, and Discard takes all of it back."
          : "This page can edit the open file.")
      }
    >
      <span>{text}</span>
    </span>
  );
}
