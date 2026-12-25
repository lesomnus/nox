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

export function isTextField(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLInputElement)
    return !["checkbox", "radio", "range", "button"].includes(target.type);
  return (
    target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
  );
}
