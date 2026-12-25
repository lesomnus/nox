import type { ServerState } from "../client";
import { getSession, holderOf, useStudio } from "../state/store";

/** Who may change a file, seen from this page. */
export function leaseOf(state: ServerState, document: string) {
  const lease = state.leases[document];
  if (!lease) return { who: "free" as const, text: "Free to edit" };
  if (lease.owner === getSession().client.session)
    return { who: "me" as const, text: "You are editing" };
  const owner = state.sessions[lease.owner];
  if (owner?.kind === "ai")
    return { who: "ai" as const, text: `${owner.label} is editing` };
  return { who: "other" as const, text: "Another session is editing" };
}

/** Whether this page can edit the open file, for the toolbar. */
export function EditorBadge() {
  const holder = useStudio(holderOf);
  const who = !holder ? "me" : holder.kind === "ai" ? "ai" : "other";
  const text = !holder
    ? "You can edit"
    : holder.kind === "ai"
      ? holder.task?.state === "submitted"
        ? "Waits for review"
        : `${holder.label} is editing`
      : "View only";
  return (
    <span
      className="editor-badge"
      data-who={who}
      title={
        who === "other"
          ? "Another session is editing this file. You can look around until it is done."
          : who === "ai"
            ? "You can look around until it is done."
            : "This page can edit the open file."
      }
    >
      {text}
    </span>
  );
}
