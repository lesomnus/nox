// Keys that were meant for a text editor which is not there any more. Without this, the Backspace
// after the last letter would delete a layer.
const CLOSED_MS = 300;
const TAKEN_MS = 1500;
let until = 0;
let everything = false;
let typed: string | undefined;

/** The person closed the editor. A key they still hold down must not delete anything. */
export function textClosed() {
  everything = false;
  until = Date.now() + CLOSED_MS;
}
/** The editor went away while somebody typed, who goes on for a moment without noticing. */
export function textTaken() {
  everything = true;
  until = Date.now() + TAKEN_MS;
}
/** An editor opens soon. What is typed until then belongs into it. */
export function textExpected() {
  typed = "";
}
/** The editor is there, or will not come. Returns what was typed meanwhile. */
export function textArrived() {
  const text = typed ?? "";
  typed = undefined;
  return text;
}

/** Whether a key on the canvas was meant for text. */
export function meantForText(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  const erases = e.key === "Backspace" || e.key === "Delete";
  if (typed !== undefined) {
    if (e.key === "Backspace") typed = typed.slice(0, -1);
    else if (e.key.length === 1) typed += e.key;
    else return erases;
    return true;
  }
  const now = Date.now();
  if (now > until) return false;
  if (!everything) return erases;
  if (!erases && e.key.length > 1 && e.key !== "Enter") return false;
  // Until there is a pause.
  until = Math.max(until, now + TAKEN_MS);
  return true;
}
