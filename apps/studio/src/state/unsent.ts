// Edits that somebody made while the servers were away. The page loads again when the dev server is
// back, which must not lose them.
import type { UnsentEdit } from "../client/session";
import { getSession, getState, nameOf, notify } from "./store";

const KEY = "nox-studio-unsent";
type Unsent = { file: string; edits: UnsentEdit[] };

/** Keeps them over a reload of this window. */
export function watchUnsent() {
  addEventListener("pagehide", () => {
    const edits = getSession().unsent();
    const { file } = getState().model;
    if (edits.length)
      sessionStorage.setItem(KEY, JSON.stringify({ file, edits }));
  });
}

/** Saves what the page before could not. Call it when the screen is known. */
export async function sendUnsent() {
  const kept = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  if (!kept) return;
  const { file, edits }: Unsent = JSON.parse(kept);
  const session = getSession();
  const { model, savedRevision } = session.getState();
  const name = nameOf(file);
  // The names of layers are only right for the version that somebody saw.
  if (
    model.file !== file ||
    edits.some((e) => !e.commands.length || e.base !== savedRevision)
  )
    return notify(
      `Studio was disconnected before your last change of ${name} was confirmed, and could not repeat it. Check whether the change is there.`,
      "error",
    );
  try {
    for (const { base, commands, summary } of edits)
      await session.apply(commands, { at: base, summary });
    notify(`Saved what you changed in ${name} while Studio was disconnected.`);
  } catch {
    // The status bar has the reason.
  }
}
