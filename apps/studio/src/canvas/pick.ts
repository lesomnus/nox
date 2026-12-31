import type { Property } from "../../../../tooling/catalog";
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
import { viewAt, viewOfPage } from "../state/lead";
import { editComponent } from "../state/screens";
import { goToField } from "../inspector/go-to-field";
import { parentOf, pathTo } from "../state/tree";
import { isContent, isRun, runsOf } from "../state/runs";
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
/** A text on the canvas that a designer double-clicked, however deep it is. */
function textUnder(press: Press) {
  for (const node of hitPath(press).reverse()) {
    const { id, instance } = identify(node);
    // The inside of a component is not on the screen's own list of layers.
    if (id !== node.id) continue;
    const found = textAt(press, node, id, true);
    if (found) return { node, id, instance };
  }
}
/** Goes one level deeper, or right to a text. */
export function drillInto(press: Press) {
  const direct = textUnder(press);
  const node = direct?.node ?? pick(press, "inside");
  if (!node) return;
  const { id, instance } = identify(node);
  const state = getState();
  // The view of a page is as large as the page. To choose it first, or what is around it, would take
  // a second double click.
  const view = viewAt(pointIn(press)) ?? viewOfPage();
  const place = view && nodeOf(view.id);
  const isPage =
    view?.id === id ||
    (!!place &&
      !layerById(state, view.id) &&
      inside(rectOf(place), pointIn(press)));
  if (id !== state.selected) {
    select(id, instance);
    if (!direct && !isPage) return;
  }
  // Nothing is nested deeper. Literal text can be edited in place.
  const text = ([id]: readonly string[]) => {
    // Only a text right there. The next one can be far away.
    const found = textAt(press, node, id, isPage);
    if (!found) {
      if (isPage) void editComponent(view!.id);
      return;
    }
    if (found.unclear) void goToField(id, found.name);
    else if (!isStill(getState()))
      startText(id, found.name, { nth: found.nth });
  };
  const layer = layerById(state, id);
  const shared = layer?.fields.some((f) => isContent(f.name) && f.unlock);
  if (shared && !isStill(state))
    void consented([id], false, "Edit the text", text);
  else text([id]);
}

/** What text is called in most components. What of it leads is what Enter edits. */
const first = ["label", "title"];
/** Texts that stand for something else, or for nothing yet. */
const last = ["placeholder", "alt"];
/** Text that nobody reads, such as an address or the ID of another element. */
const unread =
  /^(?:id|key|to|href|src)$|(?:Id|Href|Src|Url|ClassName)$|^class|-/;
const isSame = (one: unknown, other: string) =>
  String(one).trim() === other.trim();
const typed = (field: Property) =>
  field.kind === "text" && !field.locked && typeof field.value === "string";
/**
 * Text properties of a layer that a designer can type into on the canvas, the most important first.
 * Those with a name of their own count if the canvas shows them, for Nox and the app alike.
 */
export function textFields(id: string): Property[] {
  const layer = layerById(getState(), id);
  if (!layer) return [];
  const fields = layer.fields.filter(typed);
  const named = (names: readonly string[]) =>
    names.flatMap(
      (name) => fields.find((f) => f.name === name && f.value) ?? [],
    );
  const contents = fields.filter(
    (f) => isContent(f.name) && (f.value || f.name === "content"),
  );
  const known = [...contents, ...named(first), ...named(last)];
  const others = layer.html
    ? []
    : fields.filter((f) => !known.includes(f) && !unread.test(f.name));
  const { selected, instance } = getState();
  const node = others.length
    ? nodeOf(id, id === selected ? instance : 0)
    : undefined;
  const spots = node ? spotsOf(node) : [];
  const shown = others.filter(
    (f) => String(f.value).trim() && spots.some((s) => isSame(f.value, s.text)),
  );
  return [...contents, ...named(first), ...shown, ...named(last)];
}

/** A text on the canvas, as one of those that its element shows. */
type Spot = { node: FrameNode; index: number; text: string };
/** The texts of a layer, without those of the layers inside it. */
function spotsOf(owner: FrameNode): Spot[] {
  const layer = layerAt(owner);
  return [...owner.inside()].flatMap((node) =>
    layerAt(node) === layer
      ? node.texts.map((text, index) => ({ node, index, text }))
      : [],
  );
}
/** One of the places that show a text of a layer, which can show it several times. */
export const spotOf = (owner: FrameNode, text: string, nth = 0) => {
  const spots = spotsOf(owner).filter((s) => isSame(text, s.text));
  return spots[nth] ?? spots[0];
};
/** The place of a text, which can be a part of what its element shows. */
export function rectOfSpot({ node, index }: Spot): Rect {
  // One that is alone is edited in all of its element.
  const alone = !node.children.length && node.texts.length === 1;
  const spot = alone ? undefined : node.spots[index];
  return spot
    ? { ...spot, x: rectOf(node).x + spot.x - node.box.x }
    : rectOf(node);
}
type Found = {
  name: string;
  /** Which of the places that show it. */
  nth?: number;
  /** The pointer does not tell which text is meant, so somebody has to choose it by its name. */
  unclear?: true;
};
/** The property whose text is under the pointer. */
function textAt(
  press: Press,
  node: FrameNode,
  id: string,
  /** Not one beside the pointer. */
  exact = false,
): Found | undefined {
  const fields = textFields(id);
  const spots = spotsOf(node);
  const point = pointIn(press);
  const size = ({ width, height }: Rect) => width * height;
  const hits = (of: readonly Spot[], place: (spot: Spot) => Rect) =>
    of
      .map((spot) => ({ spot, text: spot.text, rect: place(spot) }))
      .filter(({ rect }) => inside(rect, point))
      .sort((a, b) => size(a.rect) - size(b.rect))[0];
  // An icon beside a text belongs to it.
  const alone = spots.filter((s) => s.node.texts.length === 1);
  const under =
    hits(spots, rectOfSpot) ??
    (exact ? undefined : hits(alone, (s) => rectOf(s.node)));
  if (under) {
    const { text } = under;
    const [field, other] = fields.filter((f) => isSame(f.value, text));
    if (field) {
      const nth = spots.filter((s) => isSame(text, s.text)).indexOf(under.spot);
      return { name: field.name, nth, ...(other && { unclear: true }) };
    }
  }
  if (exact) return;
  const shown = fields.filter((f) =>
    spots.some((s) => isSame(f.value, s.text)),
  );
  if (under && shown.length) {
    // Code gives it this text, or it is a part of the component itself.
    const locked = (layerById(getState(), id)?.fields ?? []).filter(
      (f) => isContent(f.name) && f.locked,
    );
    // Among others it has a name of its own, and `content` is all of them.
    const code = locked.find((f) => isRun(f.name)) ?? locked[0];
    return { name: (code ?? shown[0]).name, unclear: true };
  }
  if (shown.length > 1 && !shown.every((f) => isContent(f.name)))
    return { name: shown[0].name, unclear: true };
  const only = shown[0] ?? fields.find((f) => f.name === "content");
  return only && { name: only.name };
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
    const { fields = [] } = layerById(getState(), id) ?? {};
    if (!fields.some((f) => typed(f) && !unread.test(f.name)))
      return void editComponent(id);
    // The canvas shows what was just added a moment later than Layers.
    if (isBehind()) {
      const { pick } = getState();
      await until(() => !isBehind(), "").catch(() => {});
      if (getState().pick !== pick) return;
      id = getState().selected;
    }
    const [field] = textFields(id);
    if (!field) return void editComponent(id);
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
