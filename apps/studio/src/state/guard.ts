import { isTextField } from "../frame/keys";

// Keys that were meant for a text editor which is not there any more. Without this, the Backspace
// after the last letter would delete a layer.
const CLOSED_MS = 300;
const TAKEN_MS = 1500;
let until = 0;
let everything = false;
let typed: string | undefined;

/**
 * The person closed the editor. A key they still hold down must not delete anything, which is over
 * once they press another one.
 */
export function textClosed() {
  everything = false;
  until = Date.now() + CLOSED_MS;
}
/**
 * The person pressed the pointer or a key somewhere else since the editor closed, so a Delete that
 * follows is about what they chose now.
 */
export function wentOn() {
  if (!everything) until = 0;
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

/** Whether what is typed now belongs to an editor that is not there yet, or not any more. */
export const awaitsText = () =>
  typed !== undefined || (everything && Date.now() <= until);

/** The text field that had the keyboard last, until somebody leaves it. */
let field: HTMLElement | undefined;
/** When somebody finished with it, after which it may go away. */
let finished = 0;
/** Another screen came while somebody typed. Whatever comes next was meant for the last one. */
let moved = false;
const FINISHED_MS = 1000;
const isGone = (node: HTMLElement) =>
  !node.isConnected || node.matches(":disabled");

/**
 * Remembers which field somebody types in. Another window or an agent can make it go away, and
 * the next keys then arrive at the page, where they would change layers.
 */
export function watchFields() {
  const enter = ({ target }: Event) => {
    field = isTextField(target) ? (target as HTMLElement) : undefined;
    if (field) moved = false;
  };
  const leave = ({ target }: Event) =>
    // The element is only gone once whoever removes it is done.
    setTimeout(() => {
      if (field !== target || document.activeElement === target) return;
      if (!isGone(field as HTMLElement)) field = undefined;
    });
  const press = ({ target }: Event) => {
    wentOn();
    moved = false;
    if (target !== field) field = undefined;
  };
  const key = (e: KeyboardEvent) => {
    if (!isTextField(e.target)) return;
    if (!e.repeat) wentOn();
    // The press may have been on a label or a scrollbar, which leaves the focus where it is.
    const mine = (field = e.target as HTMLElement);
    const finishes =
      e.ctrlKey || e.metaKey || ["Enter", "Escape", "Tab"].includes(e.key);
    finished = finishes ? Date.now() : 0;
    if (!finishes) return;
    setTimeout(() => {
      if (field === mine && isGone(mine)) field = undefined;
    }, FINISHED_MS);
  };
  document.addEventListener("focusin", enter, true);
  document.addEventListener("focusout", leave, true);
  document.addEventListener("pointerdown", press, true);
  window.addEventListener("keydown", key, true);
  return () => {
    document.removeEventListener("focusin", enter, true);
    document.removeEventListener("focusout", leave, true);
    document.removeEventListener("pointerdown", press, true);
    window.removeEventListener("keydown", key, true);
  };
}
/**
 * Whether the field somebody typed in went away under their hands. If it can be used again, it
 * gets the keyboard back instead.
 */
export function fieldTaken() {
  if (document.activeElement !== document.body) return false;
  if (moved) return true;
  if (!field) return false;
  if (!isGone(field)) {
    field.focus();
    return false;
  }
  return Date.now() - finished > FINISHED_MS;
}
/** Whether keys do nothing, because another screen came while somebody typed. */
export const keysWait = () => moved;
/** Somebody noticed. Keys are shortcuts again. */
export function forgetField() {
  field = undefined;
  moved = false;
}

/**
 * Takes the keyboard from the field that somebody types in, because another screen comes. Keys do
 * nothing until the next press of the pointer or Escape. What was typed and not confirmed is
 * dropped, and returned with the name of the field so that somebody can be told.
 */
export async function leaveTyping() {
  const { activeElement: input } = document;
  // The assistant and dialogs have fields as well, which are not about the screen.
  if (!(input instanceof HTMLElement) || !("idle" in input.dataset))
    return undefined;
  let dropped: { name: string; text: string } | undefined;
  if (input.dataset.idle === "false") {
    const name = input.getAttribute("aria-label") ?? "";
    const text = "value" in input ? String(input.value) : input.innerText;
    dropped = { name, text };
    // Every field takes back what was typed with this key.
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve));
  }
  input.blur();
  moved = true;
  return dropped;
}

const TYPING = "nox-studio-typing";
/** Remembers over a reload that somebody was typing, for example when the dev server restarts. */
export function watchReload() {
  const leave = () => {
    const { activeElement: input } = document;
    if (input instanceof HTMLElement && input.dataset.idle === "false")
      sessionStorage.setItem(TYPING, "1");
  };
  addEventListener("pagehide", leave);
  if (sessionStorage.getItem(TYPING)) moved = true;
  sessionStorage.removeItem(TYPING);
  return () => removeEventListener("pagehide", leave);
}

/** Whether a key on the canvas was meant for text. */
export function meantForText(e: KeyboardEvent) {
  const erases = e.key === "Backspace" || e.key === "Delete";
  if (!erases && !e.repeat && !everything) until = 0;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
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
