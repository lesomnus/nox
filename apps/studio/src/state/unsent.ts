// Edits that somebody made while the servers were away. The page loads again when the dev server is
// back, which must not lose them.
import type { Missed } from "../client";
import { onlyValues, type UnsentEdit } from "../client/session";
import {
  getSession,
  getState,
  leftBehind,
  nameOf,
  notify,
  waitingCount,
} from "./store";

const KEY = "nox-studio-unsent";
/** The names of actions that still waited for the server when the page went away. */
const WAITED = "nox-studio-waited";
type Unsent = {
  file: string;
  edits: UnsentEdit[];
  /** What was not saved, as long as nobody has read it. */
  missed: Missed;
};
/** What the page before left, until the session has it. */
let kept: Unsent | undefined;

/** Keeps them over a reload of this window, also if it loads again before all of them are saved. */
export function watchUnsent() {
  // What waits for another window is only here. The browser asks before that is lost.
  addEventListener("beforeunload", (e) => {
    if (waitingCount() || leftBehind()) e.preventDefault();
  });
  addEventListener("pagehide", () => {
    const session = getSession();
    // The layers can be others by the time that they could be done.
    const waited = getState().waits.flatMap((w) =>
      w.said && !w.choice ? w.said : [],
    );
    if (waited.length) sessionStorage.setItem(WAITED, JSON.stringify(waited));
    const edits = [...(kept?.edits ?? []), ...session.unsent()].map((e) =>
      session.carry(e),
    );
    const file = kept?.file ?? getState().model.file;
    // The dev server can load the page again right after an edit was refused.
    const missed = session.missedSoFar();
    if (!edits.length && !missed.edits.length) return;
    const save = (edits: UnsentEdit[]) =>
      sessionStorage.setItem(KEY, JSON.stringify({ file, edits, missed }));
    try {
      save(edits);
    } catch {
      // The layers of a very long file take too much. The values matter more.
      save(edits.map((e) => ({ ...e, layers: undefined })));
    }
  });
}

/** Saves what the page before could not. Call it when the screen is known. */
export async function sendUnsent() {
  const waited = sessionStorage.getItem(WAITED);
  sessionStorage.removeItem(WAITED);
  // The layers can be others now, so a person decides whether to do it again.
  if (waited)
    getSession().recall({
      saved: 0,
      edits: (JSON.parse(waited) as string[]).map((what) => ({
        said: [{ what }],
        reason: "It was not done, because Studio restarted.",
      })),
    });
  const found = sessionStorage.getItem(KEY);
  if (!found) return;
  const { file, edits, missed }: Unsent = JSON.parse(found);
  kept = { file, edits, missed };
  const session = getSession();
  session.recall(missed);
  const { model, savedRevision: start } = session.getState();
  const shown = model.file === file;
  if (shown)
    for (const { base, layers } of edits) await session.adopt(base, layers);
  // All at once, so that the session can count them and keeps them over another reload.
  const saving = edits.map((edit) => {
    const { base, commands, summary, said } = edit;
    const again = base === start ? commands.length > 0 : onlyValues(commands);
    if (shown && again)
      return session.apply(commands, { at: base, summary, waited: said }).then(
        () => true,
        // The session tells about it.
        () => false,
      );
    const reason = shown
      ? "It may have been saved before the connection was lost. Check whether the change is there."
      : `Studio shows another file than ${nameOf(file)} now.`;
    session.miss(edit, new Error(reason));
    return false;
  });
  kept = undefined;
  const all = (await Promise.all(saving)).every(Boolean);
  sessionStorage.removeItem(KEY);
  if (edits.length && all)
    notify(
      `Saved what you changed in ${nameOf(file)} while Studio was disconnected.`,
    );
}
