import {
  consented,
  getState,
  hover,
  isStill,
  layerById,
  notify,
  screenLeaves,
  select,
  setFrame,
  startText,
  toggleSelected,
  type Rect,
} from "../state/store";
import { selectChildren } from "../state/actions";
import { editComponent } from "../state/screens";
import { parentOf, pathTo } from "../state/tree";
import { isContent, runsOf } from "../state/runs";
import {
  artAt,
  dom,
  hitPath,
  identify,
  inside,
  layerAt,
  nodeOf,
  pointIn,
  rectOf,
} from "./dom";
import { until } from "./capture";
import { screenSettles } from "./frames";
import type { FrameNode } from "./mirror";
import { reveal } from "./view";

type Press = { clientX: number; clientY: number };

/** An element and the layers around it, outermost first. */
function around(node: FrameNode) {
  const path: FrameNode[] = [];
  for (let n = layerAt(node); n; n = layerAt(n.parent)) path.unshift(n);
  return path;
}
/**
 * Choose which element of a nested stack a pointer means. A click stays at the
 * level of the current selection; a double click goes one level deeper or right to a text, and
 * Ctrl/Cmd goes straight to the innermost element.
 */
function pick(press: Press, how: "level" | "inside" | "deepest") {
  const path = hitPath(press);
  if (!path.length) return;
  const last = path.length - 1;
  if (how === "deepest") return path[last];
  const state = getState();
  const { layers } = state.model;
  // Elements of a component are inside its instance on the canvas, but not in the source.
  const node = nodeOf(state.selected, state.instance);
  const whole = node ? around(node) : pathTo(layers, state.selected);
  // A dialog is not inside the elements around it, so its path starts with itself.
  const start = whole.findIndex((l) => l.id === path[0].id);
  const trail = start < 0 ? [] : whole.slice(start);
  let common = 0;
  while (common < trail.length && path[common]?.id === trail[common].id)
    common++;
  const within = trail.length > 0 && common === trail.length;
  // What the screen puts into a component matters more than what the component is made of.
  if (how === "inside" && within && node?.instance) {
    const inner = path.find((n) => parentOf(layers, n.id!)?.id === node.id);
    if (inner) return inner;
  }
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
/** The last click on a screen that has no layout yet. */
let early: object | undefined;
/**
 * Whether a click came while the canvas goes from one screen to another. On the one that leaves it
 * means nothing any more, and on the new one it selects what is there once that has its layout.
 */
export function clickedEarly(e: React.PointerEvent) {
  const mine = (early = {});
  if (screenLeaves()) return true;
  if (!screenSettles()) return false;
  const { clientX, clientY, shiftKey } = e;
  const press = { clientX, clientY };
  const deep = e.ctrlKey || e.metaKey;
  const { file } = getState().model;
  const land = () => {
    const { model, mode } = getState();
    if (mine !== early || model.file !== file || mode !== "design") return;
    if (screenSettles()) return void requestAnimationFrame(land);
    enterFrame(press);
    const hit = pickAt(press, deep);
    if (!hit || !layerById(getState(), hit.id)) return;
    if (shiftKey) toggleSelected(hit.id, hit.instance);
    else select(hit.id, hit.instance);
  };
  requestAnimationFrame(land);
  return true;
}
export function hoverAt(press: Press, deep = false) {
  hover(pickAt(press, deep)?.id ?? "");
}
/** Continue in the frame under the pointer. */
export function enterFrame(press: Press) {
  setFrame(dom.arts.indexOf(artAt(press)));
}
/** The text under the pointer that a designer can type into, however deep it is. */
function textUnder(press: Press) {
  for (const node of hitPath(press).reverse()) {
    const { id, instance } = identify(node);
    // The inside of a component is not on the screen's own list of layers.
    if (id !== node.id) continue;
    const field = textFieldAt(press, node, id, true);
    if (field) return { node, id, instance };
  }
}
/** Goes one level deeper, or right to a text. */
export function drillInto(press: Press) {
  const direct = textUnder(press);
  const node = direct?.node ?? pick(press, "inside");
  if (!node) return;
  const { id, instance } = identify(node);
  const state = getState();
  if (id !== state.selected) {
    select(id, instance);
    if (!direct) return;
  }
  // Nothing is nested deeper. Literal text can be edited in place.
  const text = ([id]: readonly string[]) => {
    const field = textFieldAt(press, node, id);
    if (field) editText(id, field);
  };
  const layer = layerById(state, id);
  const shared = layer?.fields.some((f) => isContent(f.name) && f.unlock);
  if (shared && !isStill(state))
    void consented([id], false, "Edit the text", text);
  else text([id]);
}

const texts = ["content", "label", "title", "placeholder", "alt"];
/** Text properties of a layer that a designer can type into on the canvas. */
export function textFields(id: string) {
  const fields = layerById(getState(), id)?.fields ?? [];
  const names = texts.flatMap((name) =>
    name === "content"
      ? fields.flatMap((f) => (isContent(f.name) ? f.name : []))
      : name,
  );
  return names.flatMap((name) => {
    const field = fields.find((f) => f.name === name && f.kind === "text");
    const typed = field?.value || (name === "content" && field?.value === "");
    return field && !field.locked && typed !== false ? [field] : [];
  });
}
/** The property whose text is under the pointer, or the first one that can be seen. */
function textFieldAt(
  press: Press,
  node: FrameNode,
  id: string,
  /** Not one beside the pointer. */
  exact = false,
) {
  const fields = textFields(id);
  const shown = fields.filter((f) => textNode(node, String(f.value)));
  const point = pointIn(press);
  const hit = shown.find((f) =>
    inside(
      rectOfText(textNode(node, String(f.value))!, String(f.value)),
      point,
    ),
  );
  if (exact) return hit?.name;
  return (hit ?? shown[0] ?? fields.find((f) => f.name === "content"))?.name;
}
/** The element that shows a text, which can be the component itself. */
export function textNode(node: FrameNode, text: string) {
  for (const inner of node.inside())
    if (inner.texts.some((own) => own.trim() === text.trim())) return inner;
}
/** The place of a text, which can be a part of what its element shows. */
export function rectOfText(node: FrameNode, text: string): Rect {
  const at = node.texts.findIndex((own) => own.trim() === text.trim());
  // One that is alone is edited in all of its element.
  const alone = !node.children.length && node.texts.length === 1;
  const spot = alone ? undefined : node.spots[at];
  return spot
    ? { ...spot, x: rectOf(node).x + spot.x - node.box.x }
    : rectOf(node);
}
/** Whether the canvas still draws an older version than Layers shows. */
const isBehind = () => dom.link?.mirror?.revision !== getState().model.revision;
/**
 * What Enter does, on the canvas and in Layers: selects the children, or else edits the text of
 * the layer on the canvas. A component of the app without both opens by itself.
 */
export function enterSelection() {
  if (selectChildren()) return;
  const { selected: id, instance } = getState();
  if (!id) return;
  const type = async ([id]: readonly string[]) => {
    const [field] = textFields(id);
    if (!field) return void editComponent(id);
    // The canvas shows what was just added a moment later than Layers.
    if (isBehind()) {
      const { pick } = getState();
      await until(() => !isBehind(), "").catch(() => {});
      if (getState().pick !== pick) return;
      id = getState().selected;
    }
    // Nobody could see what they type.
    if (!nodeOf(id, instance)) return notify("This text is not on the canvas.");
    reveal(id);
    editText(id, field.name);
  };
  const shared = layerById(getState(), id)?.fields.some(
    (f) => isContent(f.name) && f.unlock,
  );
  if (shared) void consented([id], false, "Edit the text", type);
  else type([id]);
}
/** Type into a layer. The property defaults to the first text it has. */
export function editText(id: string, name = textFields(id)[0]?.name) {
  if (isStill(getState())) return false;
  if (name) startText(id, name);
  return !!name;
}
