const hold = (event: Event) => event.preventDefault();
/** Dialogs on their way out, with the children that were made inert for it. */
const leaving = new WeakMap<HTMLDialogElement, HTMLElement[]>();

/** Take back what leaveModal did, for a dialog that opens again before its exit ends. */
export function stopLeaving(node: HTMLDialogElement) {
  const children = leaving.get(node);
  if (!children) return;
  leaving.delete(node);
  if (node.matches(":popover-open")) node.hidePopover();
  node.removeAttribute("popover");
  node.removeEventListener("mousedown", hold);
  for (const child of children) child.inert = false;
}

/**
 * Give the keys back to the page before the exit motion, and not after it. A
 * modal dialog makes the page inert, and one that closes takes no keys itself,
 * so a key pressed during its exit would be lost.
 *
 * As a popover the dialog stays in the top layer with its backdrop until the
 * motion ends. Its style sheet lets it cover the page, so that the second click
 * of a double click still does nothing.
 */
export function leaveModal(node: HTMLDialogElement) {
  node.close();
  const children = ([...node.children] as HTMLElement[]).filter(
    (child) => !child.inert,
  );
  for (const child of children) child.inert = true;
  leaving.set(node, children);
  // A press must not take the focus from where it went back to.
  node.addEventListener("mousedown", hold);
  if ("showPopover" in node) {
    node.setAttribute("popover", "manual");
    const focused = document.activeElement;
    // To show a dialog, also as a popover, focuses it.
    node.showPopover();
    if (focused instanceof HTMLElement && focused !== document.activeElement)
      focused.focus({ preventScroll: true });
  }
}
