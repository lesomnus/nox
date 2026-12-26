/** What of the interface is text to select and copy. `studio.css` lets the browser do it. */
const quotable = (node: Node | null) => {
  const element = node instanceof Element ? node : node?.parentElement;
  return !!element && getComputedStyle(element).userSelect !== "none";
};
/** Whether somebody selected text on the page, for example in the Code panel. */
export function textSelected() {
  const chosen = document.getSelection();
  return (
    !!chosen &&
    !chosen.isCollapsed &&
    (quotable(chosen.anchorNode) || quotable(chosen.focusNode))
  );
}
/** Selects the text around the focus. Returns false if there is none. */
export function selectText(target: Element) {
  const text = target.closest(".code,[role=log],.diff,.diff-body");
  if (text) document.getSelection()?.selectAllChildren(text);
  return !!text;
}
/** A press anywhere else is about something else, so that the next copy is no text. */
export function dropText(e: PointerEvent) {
  const chosen = document.getSelection();
  if (e.button !== 0 || !chosen || chosen.isCollapsed) return;
  if (e.target instanceof Element && !quotable(e.target))
    chosen.removeAllRanges();
}
