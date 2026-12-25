import {
  getState,
  hover,
  isLocked,
  layerById,
  select,
  setFrame,
  setState,
} from "../state/store";
import { pathTo } from "../state/tree";
import { artAt, dom, hitPath, identify } from "./dom";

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
/** Continue in the frame under the pointer. */
export function enterFrame(press: Press) {
  setFrame(dom.arts.indexOf(artAt(press)));
}
export function drillInto(press: Press) {
  const node = pick(press, "inside");
  if (!node) return;
  const { id, instance } = identify(node);
  const state = getState();
  if (id !== state.selected) return select(id, instance);
  // Nothing is nested deeper. Literal text can be edited in place.
  const field = textFieldAt(press, node, id);
  if (field) editText(id, field);
}

const texts = ["content", "label", "title", "placeholder", "alt"];
/** Text properties of a layer that a designer can type into on the canvas. */
function textFields(id: string) {
  const fields = layerById(getState(), id)?.fields ?? [];
  return texts.flatMap((name) => {
    const field = fields.find((f) => f.name === name && f.kind === "text");
    return field && !field.locked && field.value ? [field] : [];
  });
}
/** The property whose text is under the pointer, or the first one that can be seen. */
function textFieldAt(press: Press, node: HTMLElement, id: string) {
  const fields = textFields(id);
  const shown = fields.filter((f) => textNode(node, String(f.value)));
  const hit = shown.find((f) => {
    const r = textNode(node, String(f.value))!.getBoundingClientRect();
    return (
      r.left <= press.clientX &&
      press.clientX <= r.right &&
      r.top <= press.clientY &&
      press.clientY <= r.bottom
    );
  });
  return (hit ?? shown[0] ?? fields.find((f) => f.name === "content"))?.name;
}
/** The element that shows a text, which can be the component itself. */
export function textNode(node: HTMLElement, text: string) {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const { data, parentElement } = walker.currentNode as Text;
    if (parentElement && data.trim() === text.trim()) return parentElement;
  }
}
/** Type into a layer. The property defaults to the first text it has. */
export function editText(id: string, name = textFields(id)[0]?.name) {
  if (isLocked(getState())) return false;
  if (name) setState({ editing: id, editingField: name });
  return !!name;
}
