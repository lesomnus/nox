import { useSyncExternalStore } from "react";
import { setPanel } from "../state/store";

let target = 0;
const listeners = new Set<(line: number) => void>();
/** Open the Code panel at a line. */
export function showCode(line: number) {
  show(undefined);
  open(line);
}
function open(line: number) {
  target = line;
  setPanel("bottom", { open: true, tab: "code" });
  for (const notify of listeners) notify(line);
}
/** Receive requests, including one made before the panel was open. */
export function onShowCode(notify: (line: number) => void) {
  listeners.add(notify);
  if (target) notify(target);
  target = 0;
  return () => void listeners.delete(notify);
}

let sheet: string | undefined;
const watchers = new Set<() => void>();
function show(next: string | undefined) {
  if (next === sheet) return;
  sheet = next;
  for (const notify of watchers) notify();
}
/** Open the Code panel at a line of a style sheet, given its document. */
export function showSheet(document: string, line: number) {
  show(document);
  // The panel has to draw the other file first.
  requestAnimationFrame(() => open(line));
}
/** Go back to the source of the screen. */
export const hideSheet = () => show(undefined);
/** The style sheet that the Code panel shows instead of the screen. */
export const useShownSheet = () =>
  useSyncExternalStore(
    (notify) => {
      watchers.add(notify);
      return () => void watchers.delete(notify);
    },
    () => sheet,
  );
