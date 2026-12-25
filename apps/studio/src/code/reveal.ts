import { setPanel } from "../state/store";

let target = 0;
const listeners = new Set<(line: number) => void>();
/** Open the Code panel at a line. */
export function showCode(line: number) {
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
