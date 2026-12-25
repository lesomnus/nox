type Press = Pick<
  KeyboardEvent,
  "key" | "code" | "ctrlKey" | "metaKey" | "altKey"
>;
/** Alt measures and copies, and together with one of the others it leads into the app. */
export const modifiers = ["Alt", "Control", "Meta"];
/** The shortcuts of Studio that also work while the app has the focus. */
export function reservedKey(e: Press) {
  if (!e.ctrlKey && !e.metaKey) return;
  const key = e.key.toLowerCase();
  if (key === "e") return "mode";
  if (key === "j") return "assistant";
  if (key === "o") return "open";
  if (key === "/" || e.code === "Slash") return "actions";
  if (e.code === "Backslash") return "bare";
}

const typed = new Set(["textbox", "searchbox", "spinbutton"]);
/**
 * Whether a key goes into text, so that it is no shortcut. Everything that handles keys for the
 * whole page asks this. An event may not tell, for example if the field appeared during it.
 */
export const typesText = (e: Event) =>
  [e.composedPath()[0] ?? e.target, document.activeElement].some(
    (target) =>
      isTextField(target) ||
      (target instanceof HTMLElement && typed.has(target.role ?? "")),
  ) ||
  (e instanceof KeyboardEvent && e.isComposing);

export function isTextField(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLInputElement)
    return !["checkbox", "radio", "range", "button"].includes(target.type);
  return (
    target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
  );
}
