// Edits that somebody made while the servers were away. The page loads again when the dev server is
// back, which must not lose them.
import type { UnsentEdit } from "../client/session";
import { getSession, getState, nameOf, notify } from "./store";

const KEY = "nox-studio-unsent";
type Unsent = {
  file: string;
  edits: UnsentEdit[];
  /** Why earlier ones were not saved, as long as nobody has read it. */
  problem?: string;
};
/** What the page before left, without what is saved again by now. */
let kept: Unsent | undefined;

/** Keeps them over a reload of this window, also if it loads again before all of them are saved. */
export function watchUnsent() {
  addEventListener("pagehide", () => {
    const [saving, ...rest] = kept?.edits ?? [];
    const same = JSON.stringify(saving?.commands);
    // The one that is being saved again is among those of the session, if the connection broke.
    const own = getSession()
      .unsent()
      .filter((e) => JSON.stringify(e.commands) !== same);
    const edits = [...(saving ? [saving] : []), ...rest, ...own];
    const file = kept?.file ?? getState().model.file;
    // The dev server can load the page again right after an edit was refused.
    const { conflict, error } = getSession().getState();
    const refused = [conflict, error].find((p) => p?.late)?.message;
    const problem = refused ?? kept?.problem;
    if (edits.length || problem)
      sessionStorage.setItem(KEY, JSON.stringify({ file, edits, problem }));
  });
}

const isValue = ({ commands }: UnsentEdit) =>
  commands.length > 0 &&
  commands.every((c) => c.type === "set" || c.type === "unset");

/** Whether the layers still have the names that the edits use. */
async function stillFit(edits: readonly UnsentEdit[]) {
  const session = getSession();
  const { savedRevision } = session.getState();
  const bases = new Set(edits.map((e) => e.base));
  if ([...bases].every((base) => base === savedRevision))
    return edits.every((e) => e.commands.length > 0);
  // The first ones can be saved already. A value can be set twice, and nothing else can.
  if (!edits.every(isValue)) return false;
  for (const base of bases)
    if (!(await session.onlyOwnValues(base, savedRevision))) return false;
  return true;
}

/** Saves what the page before could not. Call it when the screen is known. */
export async function sendUnsent() {
  const found = sessionStorage.getItem(KEY);
  if (!found) return;
  const { file, edits, problem }: Unsent = JSON.parse(found);
  kept = { file, edits: [...edits], problem };
  const session = getSession();
  const name = nameOf(file);
  const done = (refused?: string) => {
    kept = undefined;
    sessionStorage.removeItem(KEY);
    const text = [problem, refused].filter(Boolean).join(" ");
    // A notice would give way to the next one.
    if (text) session.explain(text);
  };
  if (!edits.length) return done();
  const { model, savedRevision } = session.getState();
  const fits =
    model.file === file && (await stillFit(edits).catch(() => false));
  if (!fits)
    return done(
      `Studio was disconnected before your last change of ${name} was confirmed, and could not repeat it. Check whether the change is there.`,
    );
  let saved = 0;
  let reason = "";
  for (const { commands, summary } of edits) {
    try {
      await session.apply(commands, { at: savedRevision, summary });
      saved++;
    } catch (e) {
      reason = (e as Error).message;
    }
    kept.edits.shift();
  }
  if (saved < edits.length)
    return done(
      `Studio was disconnected, and saved only ${saved} of your ${edits.length} changes in ${name}. ${reason}`,
    );
  done();
  notify(`Saved what you changed in ${name} while Studio was disconnected.`);
}
