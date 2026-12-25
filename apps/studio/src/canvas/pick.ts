import {
  getState,
  hover,
  isLocked,
  layerById,
  select,
  setState,
} from "../state/store";
import { pathTo } from "../state/tree";
import { hitPath, identify } from "./dom";

type Press = { clientX: number; clientY: number };

/**
 * Choose which element of a nested stack a pointer means. A click stays at the
 * level of the current selection; a double click goes one level deeper, and
 * Ctrl/Cmd goes straight to the innermost element.
 */
function pick(press: Press, how: "level" | "inside" | "deepest") {
  const path = hitPath(press);
  if (!path.length) return;
  const last = path.length - 1;
  if (how === "deepest") return path[last];
  const state = getState();
  const trail = pathTo(state.model.layers, state.selected);
  let common = 0;
  while (
    common < trail.length &&
    path[common]?.dataset.noxNode === trail[common].id
  )
    common++;
  const within = trail.length > 0 && common === trail.length;
  // The root works like a frame: its children are directly clickable.
  const level =
    how === "inside" || (within && common === 1)
      ? common
      : within
        ? common - 1
        : common;
  return path[Math.min(last, Math.max(level, 1))];
}
export function pickAt(press: Press, deep = false) {
  const node = pick(press, deep ? "deepest" : "level");
  return node && identify(node);
}
export function hoverAt(press: Press, deep = false) {
  hover(pickAt(press, deep)?.id ?? "");
}
export function drillInto(press: Press) {
  const node = pick(press, "inside");
  if (!node) return;
  const { id, instance } = identify(node);
  const state = getState();
  if (id !== state.selected) return select(id, instance);
  // Nothing is nested deeper. Literal text can be edited in place.
  const content = layerById(state, id)?.fields.find(
    (f) => f.name === "content",
  );
  if (content && !content.locked && !isLocked(state)) setState({ editing: id });
}
