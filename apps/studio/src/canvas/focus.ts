import { isTextField } from "../frame/keys";
import { keysWait } from "../state/guard";
import { dom } from "./dom";

/** The next keys are about the selection. */
export const focusCanvas = () => dom.viewport?.focus({ preventScroll: true });

const popup = "dialog,[role=menu],[role=listbox],.setting-menu";
const popupOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest(popup) : null;

/**
 * Whatever opens a dialog or a menu would get the focus back when it closes, and the next Enter
 * would press it again. The canvas gets it instead. A text field and a row in Layers keep theirs,
 * and so does what somebody who walks through the page with the keyboard opened a menu with.
 * Escape takes back that a dialog was opened, so it leads to where that was done.
 */
export function watchPopups() {
  let byKey = false;
  let escaped = false;
  /** Outside of every popup. */
  let last: Element | null = null;
  let open:
    | { opener: Element | null; walks: boolean; isDialog: boolean }
    | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    const { activeElement: now } = document;
    // A dialog that fades out still has the page.
    if (!open || popupOf(now) || document.querySelector("dialog:modal")) return;
    const { opener, walks, isDialog } = open;
    open = undefined;
    if (now !== document.body && now !== opener) return;
    if (escaped && opener && (isDialog || walks || keeps(opener))) {
      // The pointer may have pressed it, but now somebody has to see where the keyboard is.
      const options = { preventScroll: true, focusVisible: true };
      if (now === opener) (opener as HTMLElement).blur();
      (opener as HTMLElement).focus(options);
      if (document.activeElement === opener) return;
    }
    if (now !== document.body && (walks || keeps(now!))) return;
    // The keys of somebody who typed there are not meant for the screen that came instead.
    if (!keysWait()) focusCanvas();
  };
  // The popup gives the focus back in its own time.
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(settle);
  };
  const enter = ({ target }: FocusEvent) => {
    const inside = popupOf(target);
    if (!inside) {
      last = target as Element;
      if (open) later();
      return;
    }
    const isDialog = !!inside.closest("dialog");
    // A menu can lead to a dialog, which is about something else than its opener.
    if (open) {
      open.walks &&= !isDialog;
      open.isDialog ||= isDialog;
    } else open = { opener: last, walks: byKey && !isDialog, isDialog };
  };
  const leave = ({ target }: FocusEvent) => {
    if (popupOf(target)) later();
    else if (target === last)
      setTimeout(() => {
        if (document.activeElement === document.body) last = null;
      });
  };
  const input = (e: Event) => {
    byKey = e.type === "keydown";
    escaped = e instanceof KeyboardEvent && e.key === "Escape";
  };
  document.addEventListener("focusin", enter, true);
  document.addEventListener("focusout", leave, true);
  window.addEventListener("keydown", input, true);
  window.addEventListener("pointerdown", input, true);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("focusin", enter, true);
    document.removeEventListener("focusout", leave, true);
    window.removeEventListener("keydown", input, true);
    window.removeEventListener("pointerdown", input, true);
  };
}
const keeps = (node: Element) =>
  isTextField(node) || node.matches("[role=treeitem],iframe");
