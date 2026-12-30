import type { Layer, NodeCommand } from "../../../../tooling/catalog";
import {
  copyCommands,
  moveCommands,
  textPlaces,
  withSpaces,
} from "../state/arrange";
import { shift } from "../state/shift";
import { appInfo, usesNox } from "../state/app";
import { isLockedLayer, whyHeld } from "../state/aside";
import { isUnsure, onceKnown } from "../state/known";
import { guidesNow, guidesShown } from "../state/guides";
import { isUtility } from "../state/html";
import { stepsOf, utilityFor } from "../state/tailwind";
import {
  fits,
  fitsRoot,
  homeless,
  isLine,
  takesWord,
  refusal,
  refusalOfNew,
  ROOT,
  taken,
  isFull,
} from "../state/nesting";
import { takesAny } from "../palette/components";
import {
  areLoose,
  cancelling,
  current,
  dragEdit,
  dragProps,
  getState,
  isLoose,
  layerById,
  layerNow,
  getSession,
  nameOfLayer,
  notify,
  onSelection,
  pendingValues,
  withPending,
  run,
  select,
  separateCopies,
  selectAll,
  setEach,
  setState,
  startText,
  type Drag,
  type Tool,
  type Guide,
  type Rect,
  type Value,
} from "../state/store";
import { insertShown } from "../state/overlays";
import { partHome } from "../state/table";
import {
  childrenOf,
  outermost,
  parentOf,
  pathTo,
  siblingsOf,
} from "../state/tree";
import { textArrived, textExpected } from "../state/guard";
import { spotFor, valueAt, type Part } from "../state/spacing";
import { holdRule, saveRule, type ClassRule } from "./class-rule";
import { showSpacing, withSpacing, wordIn } from "./spacing-rule";
import { lastName } from "../state/parts";
import {
  frameStart,
  bottom,
  clipsOf,
  contains,
  dom,
  hitPath,
  holderIn,
  inside as within,
  nodeOf,
  overlaps,
  pointIn,
  rectOf,
  right,
} from "./dom";
import { clearHint, setHint } from "./follow";
import { startGesture } from "./gesture";
import type { FrameNode } from "./mirror";
import {
  carry,
  clearPreview,
  cssOf,
  draw,
  putDown,
  isToken,
  nearestToken,
  tokensOf,
  toPixels,
} from "./preview";
import { nearest, REACH, sizeSnapper, snapBox } from "./snap";
import {
  flowAxis,
  flowChildren,
  flowIndex,
  flowLine,
  spacingRegions,
  type Axis,
} from "./spacing";

/** What a drawn Box is filled with, because an empty one could not be seen. */
const drawn = "raised";
type Point = { x: number; y: number };
type Press = { clientX: number; clientY: number };
export const noDrag = () => {
  clearPreview();
  putDown();
  // From now on a style sheet shows the last position, until the app itself does.
  draw();
  clearHint();
  setState({ drag: undefined });
};
/** Says what kind of drag goes on. Everything that changes with the pointer is in the hint. */
export function dragging(next: Drag) {
  if (JSON.stringify(getState().drag) !== JSON.stringify(next))
    setState({ drag: next });
}
export const fieldOf = (layer: Layer | undefined, name: string) =>
  layer?.fields.find((f) => f.name === name);
export const editable = (layer: Layer | undefined, name: string) => {
  const field = fieldOf(layer, name);
  return !!field && !field.locked;
};
/** The value of a property, including an edit that is still being saved. */
function valueNow(layer: Layer, name: string) {
  const pending = pendingValues(getState().edit.overlay, layer.id);
  return name in pending ? pending[name] : fieldOf(layer, name)?.value;
}
const describe = (value: Value) =>
  isToken(value, "space")
    ? `${value} · ${toPixels(value, "space")}`
    : String(value);
/** Ctrl/Cmd turns snapping off for as long as it is held. */
const isFree = (event: PointerEvent) => event.ctrlKey || event.metaKey;

export type Edge = { x: -1 | 0 | 1; y: -1 | 0 | 1 };

/** What decides about a size: the property, or the `style` of a component, which wins over it. */
export function sizeName(layer: Layer, name: "width" | "height") {
  const styled = layer.html ? undefined : fieldOf(layer, `style/${name}`);
  const isSaid =
    styled?.utility === undefined &&
    (styled?.value !== undefined || styled?.locked !== undefined);
  return isSaid ? styled!.name : name;
}

/**
 * How far the grabbed edge moves per pixel of size. A centered element grows
 * in both directions, so its edge covers half the distance.
 */
async function edgeRatio(
  id: string,
  node: FrameNode,
  axis: Axis,
  sign: number,
): Promise<number> {
  const name = axis === "x" ? "width" : "height";
  const before = node.box;
  const size = Math.round(before[name]) + 10;
  const values = { [name]: size };
  const { instance } = getState();
  const [after] = (await dom.link?.measure([{ id, instance, values }])) ?? [];
  if (!after) return 1;
  const edge = (r: typeof before) =>
    axis === "x" ? (sign > 0 ? right(r) : r.x) : sign > 0 ? bottom(r) : r.y;
  const ratio = (sign * (edge(after) - edge(before))) / (size - before[name]);
  return ratio > 0.2 ? ratio : 1;
}

/**
 * Starts a drag from what is there without the one that was just cancelled. What the pointer does
 * until the canvas shows that is done over. A click has no need to wait, and would undo what
 * somebody selected since.
 */
function onceBack(press: Press, layer: Layer, start: (layer: Layer) => void) {
  const wait = cancelling();
  if (!wait) return start(layer);
  const { revision } = getState().model;
  const events: { move?: PointerEvent; end?: PointerEvent } = {};
  let over = false;
  const go = () => {
    const now = layerById(getState(), current(layer.id, revision));
    if (over || !now) return;
    over = true;
    start(now);
    for (const event of [events.move, events.end])
      if (event)
        // The same one cannot be on its way twice.
        document.documentElement.dispatchEvent(
          new PointerEvent(event.type, event),
        );
  };
  startGesture(press, {
    move: (event) => (events.move = event),
    end: (moved, event) => {
      events.end = event;
      if (!moved) go();
    },
    cancel: () => (over = true),
  });
  void wait.then(go);
}

/** The lines from the rulers that a drag can stop at, measured as the layers are. */
const pulledLines = () => {
  if (!guidesShown()) return { x: [], y: [] };
  const { x, y } = guidesNow();
  const start = frameStart(getState().frame);
  return { x: x.map((at) => at + start), y };
};
export const startResize = (press: Press, layer: Layer, edge: Edge) =>
  onceBack(press, layer, (layer) => resize(press, layer, edge));
function resize(press: Press, layer: Layer, edge: Edge) {
  const { instance, view } = getState();
  const node = nodeOf(layer.id, instance);
  if (!node) return;
  const from = rectOf(node);
  const own = { x: sizeName(layer, "width"), y: sizeName(layer, "height") };
  const horizontal = !!edge.x && editable(layer, own.x);
  const vertical = !!edge.y && editable(layer, own.y);
  let [rx, ry] = [1, 1];
  const pulled = pulledLines();
  let snapX = sizeSnapper(node, "x", edge.x, rx, pulled.x);
  let snapY = sizeSnapper(node, "y", edge.y, ry, pulled.y);
  let latest: (() => void) | undefined;
  // The frame answers in a moment. What was dragged until then is done over.
  const known = Promise.all([
    horizontal ? edgeRatio(layer.id, node, "x", edge.x) : 1,
    vertical ? edgeRatio(layer.id, node, "y", edge.y) : 1,
  ]).then((ratios) => {
    if (ratios[0] === rx && ratios[1] === ry) return;
    [rx, ry] = ratios;
    snapX = sizeSnapper(node, "x", edge.x, rx, pulled.x);
    snapY = sizeSnapper(node, "y", edge.y, ry, pulled.y);
    latest?.();
  });
  const drag = dragProps(layer.id, `Resize ${nameOfLayer(layer)}`);
  startGesture(press, {
    cursor: !vertical
      ? "ew-resize"
      : !horizontal
        ? "ns-resize"
        : edge.x === edge.y
          ? "nwse-resize"
          : "nesw-resize",
    move: function move(event, dx, dy) {
      latest = () => move(event, dx, dy);
      let width = from.width + (dx * edge.x) / view.zoom / rx;
      let height = from.height + (dy * edge.y) / view.zoom / ry;
      const guides: Guide[] = [];
      if (event.shiftKey && horizontal && vertical) {
        const scale = Math.max(width / from.width, height / from.height);
        width = from.width * scale;
        height = from.height * scale;
      } else if (!isFree(event)) {
        const x = horizontal ? snapX(width, view.zoom) : undefined;
        const y = vertical ? snapY(height, view.zoom) : undefined;
        width = x?.size ?? width;
        height = y?.size ?? height;
        guides.push(...(x?.guides ?? []), ...(y?.guides ?? []));
      }
      const values: Record<string, number> = {};
      if (horizontal) values[own.x] = Math.max(1, Math.round(width));
      if (vertical) values[own.y] = Math.max(1, Math.round(height));
      dragging({ kind: "value", part: "size" });
      setHint({ label: "", guides });
      drag.update(values);
    },
    end: () => {
      void known.then(() => {
        noDrag();
        void drag.commit();
      });
    },
    cancel: () => {
      latest = undefined;
      drag.cancel();
      noDrag();
    },
  });
}

/** The other gaps or paddings in this frame, to make spacing equal. */
function spacingElsewhere(id: string, name: "gap" | "padding") {
  const found: { px: number; rects: Rect[] }[] = [];
  for (const layer of getState().model.layers) {
    if (layer.id === id || !fieldOf(layer, name)) continue;
    const node = nodeOf(layer.id);
    const regions = node && spacingRegions(node);
    for (const { rect, ...at } of regions?.[
      name === "gap" ? "gaps" : "padding"
    ] ?? []) {
      const upright =
        "axis" in at
          ? at.axis === "y"
          : at.side === "top" || at.side === "bottom";
      const px = upright ? rect.height : rect.width;
      if (px < 1) continue;
      const same = found.find((f) => Math.abs(f.px - px) < 0.5);
      if (same) same.rects.push(rect);
      else found.push({ px: Math.round(px), rects: [rect] });
    }
  }
  return found;
}

/**
 * Drag a gap or a padding region. It snaps to the spacing tokens and to spacing elsewhere on the
 * screen. A token stays a token, and Shift turns pixels into one. With a `rule` it changes the
 * style sheet that the size comes from, and not the element.
 */
export const startSpacing = (
  press: Press,
  layer: Layer,
  region: Region,
  click: () => void,
  rule?: ClassRule,
) =>
  onceBack(press, layer, (layer) => space(press, layer, region, click, rule));
type Region = Part;
/** Pixels of a length that is the same everywhere, unlike `2em` or `5%`. */
function fixedPixels(value: Value | undefined) {
  if (typeof value === "number") return value;
  if (isToken(value, "space")) return toPixels(value, "space");
  const text = String(value ?? "");
  if (tokenOf(text)) return toPixels(text);
  const [, digits] = /^([\d.]+)(?:px)?$/.exec(text) ?? [];
  const px = Number(digits ?? NaN);
  return Number.isFinite(px) && (text.endsWith("px") || !px) ? px : undefined;
}
/** The token that a word of a shorthand stands for. */
const tokenOf = (css: string) =>
  tokensOf("space").find((name) => cssOf(name, "space") === css);
/** Where a padding or a gap of an element comes from, and how large it is. */
export function spacingOf(given: Layer, region: Region, node?: FrameNode) {
  const layer = layerNow(withPending(given));
  const look = node?.look;
  const now =
    look &&
    ("padding" in region
      ? look.padding[region.padding]
      : region.gap === "x"
        ? look.columnGap
        : look.rowGap);
  const others = !look
    ? []
    : "padding" in region
      ? Object.values(look.padding)
      : [look.columnGap, look.rowGap];
  // The canvas shows an edit a moment after it was made.
  const waits = Object.keys(
    pendingValues(getState().edit.overlay, layer.id),
  ).some((name) => /padding|gap|className/i.test(name));
  const spot = spotFor(layer, region, {
    alike: others.every((px) => px === now),
    fits: (value) => {
      const px = fixedPixels(value);
      return waits || !look || px === undefined || Math.abs(px - now!) < 1;
    },
  });
  return { spot, px: fixedPixels(spot.value) ?? now ?? 0 };
}
/** Whether code decides about a gap. */
export const isGapLocked = (layer: Layer, axis: Axis, node: FrameNode) =>
  spacingOf(layer, { gap: axis }, node).spot.locked;
function space(
  press: Press,
  layer: Layer,
  region: Region,
  click: () => void,
  rule: ClassRule | undefined,
) {
  const { view, instance } = getState();
  const node = nodeOf(layer.id, instance);
  const { spot, px: start } = spacingOf(layer, region, node);
  const { name } = spot;
  const part = "gap" in region ? "gap" : region.padding;
  if (spot.locked) return click();
  const drag = dragProps(layer.id);
  const word = rule ? wordIn(rule, region) : spot.value;
  const wasToken = isToken(word, "space") || !!tokenOf(String(word));
  // An element of HTML does not know the tokens. Its scale is the one of the classes. A rule can
  // use the variables of the theme, if the app has them.
  const named = !layer.html || (!!rule && (wasToken || !!layer.themed));
  const token = named && wasToken;
  const elsewhere = spacingElsewhere(
    layer.id,
    "gap" in region ? "gap" : "padding",
  );
  const theme =
    !rule && isUtility(layer, name) ? appInfo().utilities : undefined;
  const tokens = theme
    ? stepsOf(theme)
    : tokensOf("space").map((name) => ({ name, px: toPixels(name, "space") }));
  const horizontal =
    "gap" in region
      ? region.gap === "x"
      : region.padding === "left" || region.padding === "right";
  const sign =
    "padding" in region && ["right", "bottom"].includes(region.padding)
      ? -1
      : 1;
  holdRule(rule);
  let changed: Record<string, Value> | undefined;
  startGesture(press, {
    cursor: horizontal ? "ew-resize" : "ns-resize",
    move: (event, dx, dy) => {
      const delta = (sign * (horizontal ? dx : dy)) / view.zoom;
      let px = Math.max(0, Math.round(start + delta));
      const free = isFree(event);
      if (!free)
        px =
          nearest([...tokens, ...elsewhere], (s) => s.px - px, 1.5)?.px ?? px;
      const asToken = !free && named && (token || event.shiftKey);
      const value = asToken ? nearestToken(px, "space") : px;
      const shown = asToken ? toPixels(value, "space") : px;
      const near = tokens.find((t) => t.px === px);
      dragging({ kind: "value", part });
      const label =
        near && !asToken && !free && named
          ? `${px} · Shift for ${near.name}`
          : near && theme
            ? `${px} · ${utilityFor(lastName(name), px, theme)}`
            : describe(value);
      setHint({
        label: rule ? `${label} · .${rule.className}` : label,
        equal: elsewhere.find((s) => s.px === shown)?.rects,
      });
      if (rule) {
        changed = withSpacing(rule, region, value);
        return showSpacing(layer.id, rule, changed);
      }
      drag.update({
        [name]: valueAt(spot, value, (v) => (v ? cssOf(v, "space") : "0")),
      });
    },
    end: (moved) => {
      noDrag();
      if (rule && changed && moved) return void saveRule(rule, changed);
      holdRule(undefined);
      if (moved) void drag.commit();
      else click();
    },
    cancel: () => {
      if (rule) clearPreview();
      holdRule(undefined);
      drag.cancel();
      noDrag();
    },
  });
}

const orderable = (layer: Layer) =>
  siblingsOf(getState().model.layers, layer.id).filter(
    (l) => l.reorderGroup && l.reorderGroup === layer.reorderGroup,
  );

/** An element in a container, or a text among them, which has a place and no element. */
export type FlowItem = { node?: FrameNode; place?: number; rect: Rect };
const placeOf = (
  node: FrameNode | undefined,
  parent: Layer,
  layers: readonly Layer[],
) => {
  const layer = node?.id ? layers.find((l) => l.id === node.id) : undefined;
  return layer && parentOf(layers, layer.id)?.id === parent.id
    ? layer.index
    : undefined;
};
/** Everything in a container that something can go in front of. `node` holds its children. */
export function itemsIn(
  parent: Layer,
  node: FrameNode,
  /** The version that the node was measured in. */
  layers: readonly Layer[] = getState().model.layers,
): FlowItem[] {
  const children = flowChildren(node);
  const texts = textPlaces(layers, parent);
  // The app can show a text in parts, or somewhere else.
  if (texts.length !== node.spots.length) return children;
  const { frame, spots } = node;
  const left = texts.map((place, i): FlowItem & { place: number } => ({
    place,
    rect: rectOf({ frame, box: spots[i] }),
  }));
  const items = children.flatMap((child): FlowItem[] => {
    const place = placeOf(child.node, parent, layers) ?? -1;
    const before = left.filter((text) => text.place < place).length;
    return [...left.splice(0, before), child];
  });
  return [...items, ...left];
}
/** Turn a position among the items of a container into one that `index` of a command means. */
export function slotAt(
  parent: Layer,
  items: readonly FlowItem[],
  position: number,
  layers: readonly Layer[] = getState().model.layers,
) {
  const at = (item: FlowItem | undefined) =>
    item?.place ?? placeOf(item?.node, parent, layers);
  if (position === items.length) return undefined;
  const next = at(items[position]);
  if (next !== undefined) return next;
  // The neighbor is a plain element or comes from an expression.
  for (let i = position - 1; i >= 0; i--) {
    const before = at(items[i]);
    if (before !== undefined) return before + 1;
  }
  return position ? undefined : 0;
}
/** The line where something would go that has this `index` in a container. */
export function lineBefore(parent: Layer, node: FrameNode, index: number) {
  const { layers } = getState().model;
  const items = itemsIn(parent, node);
  if (!items.length) return;
  const at = items.findIndex(
    (item) => (item.place ?? placeOf(item.node, parent, layers) ?? -1) >= index,
  );
  const rects = items.map((item) => item.rect);
  return flowLine(node, rects, flowAxis(node), at < 0 ? items.length : at);
}
/** Where a point falls inside a container, for a line and an insertion. */
function locateSlot(press: Press, parent: Layer, node: FrameNode) {
  node = holderIn(node);
  const items = itemsIn(parent, node);
  const rects = items.map((c) => c.rect);
  const axis = flowAxis(node);
  const position = flowIndex(rects, axis, pointIn(press));
  return {
    index: slotAt(parent, items, position),
    line: rects.length ? flowLine(node, rects, axis, position) : undefined,
  };
}

type Target = {
  layer: Layer;
  rect: Rect;
  /** Areas that hide the rest of the container. */
  clips: Rect[];
  node: FrameNode;
  axis: Axis;
  items: FlowItem[];
  /** It can hold what is dragged. */
  takes: boolean;
  /** So can the container around it, so there is a place next to it. */
  beside: boolean;
};
/**
 * The containers of the active frame before a drag. The app shows every position of the drag, so
 * what is under the pointer keeps moving. Places are found in the arrangement from the start.
 */
function containersNow(
  layers: readonly Layer[],
  takes: (layer: Layer) => boolean,
  /** The line of text that something is dragged out of. */
  from?: Layer,
): Target[] {
  return (dom.link?.mirror?.nodes ?? []).flatMap((node) => {
    const layer = node.id && layers.find((l) => l.id === node.id);
    if (!layer || !(layer.container || isLine(layer))) return [];
    // A paragraph is no obstacle for what cannot go into it.
    if (isLine(layer) && !takes(layer)) return [];
    const holder = holderIn(node);
    const parent = parentOf(layers, layer.id);
    // A word stays a word: from one line it goes into another one, and not between them.
    const joins =
      from &&
      from !== layer &&
      isLine(layer) &&
      !pathTo(layers, layer.id).some((l) => l !== layer && isLine(l));
    return [
      {
        takes: takes(layer),
        beside:
          !joins &&
          isLoose(layer) &&
          !!parent &&
          takes(parent) &&
          // A dialog is not where its element is.
          node.look.position !== "fixed",
        layer,
        node: holder,
        clips: clipsOf(node),
        rect: rectOf(node),
        axis: flowAxis(holder),
        items: itemsIn(layer, holder, layers),
      },
    ];
  });
}
/** Where a point falls among the children a container had, without those being dragged. */
function slotIn(
  { layer, items, axis }: Target,
  point: Point,
  skip: readonly string[],
  layers: readonly Layer[],
) {
  const rest = items.filter((c) => !skip.includes(c.node?.id ?? ""));
  const rects = rest.map((c) => c.rect);
  const position = flowIndex(rects, axis, point);
  return { position, index: slotAt(layer, rest, position, layers) };
}

/** How much of a container at its edges means next to it, on each side. */
const EDGE = 0.25;
const EDGE_PX = 8;
/** Inside a container that was entered, only the outermost pixels lead out of it again. */
const LEAVE_PX = 4;
/** This far outside of a line of text the pointer has clearly left it. */
const OUT_PX = 12;
const grown = ({ x, y, width, height }: Rect, by: number): Rect => ({
  x: x - by,
  y: y - by,
  width: width + 2 * by,
  height: height + 2 * by,
});
/** The same place on the closest line of a text, for a pointer above the first or below the last. */
function ontoLine(rects: readonly Rect[], point: Point): Point {
  if (!rects.length) return point;
  const middle = ({ y, height }: Rect) => y + height / 2;
  const first = rects.reduce((a, b) => (bottom(b) < bottom(a) ? b : a));
  const last = rects.reduce((a, b) => (b.y > a.y ? b : a));
  if (rects.every((r) => point.y < r.y)) return { ...point, y: middle(first) };
  if (rects.every((r) => point.y > bottom(r)))
    return { ...point, y: middle(last) };
  return point;
}
/** How long the pointer has to rest on a container with content before the element goes inside. */
export const HOLD_MS = 800;
/** A hand that holds still moves by a few pixels. More than this is on its way elsewhere. */
const STILL_PX = 6;

/**
 * Chooses between inside a container and next to it. Next to it is what somebody reorders for, so
 * the edges mean that, and so does the middle of a container with content until the pointer
 * holds still there or Ctrl/Cmd is held.
 */
class Aim {
  /** Where the pointer rests, and since when. */
  private rest: { point: Point; since: number } | undefined;
  private entered = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The container the element goes next to. Holding still since then leads inside. */
  beside: { target: Target; since?: number; after: boolean } | undefined;

  constructor(
    /** What is dragged is in these already. */
    private around: readonly string[],
    /** Called when the pointer has been in a container for long enough. */
    private again: () => void,
  ) {}

  at(targets: readonly Target[], point: Point, atOnce: boolean) {
    const { zoom } = getState().view;
    // Later containers are inside earlier ones or painted above them.
    const under = targets.filter(
      (t) => within(t.rect, point) && t.clips.every((c) => within(c, point)),
    );
    const top = under.at(-1);
    const middles = new Set<string>();
    let found: Target | undefined;
    this.beside = undefined;
    const now = performance.now();
    const { rest } = this;
    if (
      !rest ||
      Math.hypot(rest.point.x - point.x, rest.point.y - point.y) * zoom >
        STILL_PX
    )
      this.rest = { point, since: now };
    const { since } = this.rest!;
    for (const target of under) {
      if (!top || !isInside(top.node, target.node)) continue;
      const { id } = target.layer;
      const { parent } = target.node;
      if (target.beside && parent && !this.around.includes(id)) {
        const axis = flowAxis(parent);
        const { start, length, at } =
          axis === "x"
            ? { start: target.rect.x, length: target.rect.width, at: point.x }
            : { start: target.rect.y, length: target.rect.height, at: point.y };
        const wide = Math.max(length * EDGE, EDGE_PX / zoom);
        const edge = Math.min(
          this.entered.has(id) ? LEAVE_PX / zoom : wide,
          // A small container has a middle as well.
          length * 0.4,
        );
        const next = { target, after: at > start + length / 2 };
        if (at < start + edge || at > start + length - edge) {
          this.beside ??= next;
          break;
        }
        middles.add(id);
        if (
          !this.entered.has(id) &&
          target.items.length &&
          !atOnce &&
          now - since < HOLD_MS
        ) {
          // Go on, because the time counts for the containers inside as well.
          this.beside ??= { ...next, since };
          continue;
        }
        if (!this.beside) this.entered.add(id);
      }
      if (target.takes && !this.beside) found = target;
    }
    for (const id of this.entered)
      if (!middles.has(id)) this.entered.delete(id);
    clearTimeout(this.timer);
    if (this.beside?.since !== undefined)
      this.timer = setTimeout(this.again, since + HOLD_MS - now + 1);
    return found;
  }
  stop() {
    clearTimeout(this.timer);
  }
}
const isInside = (node: FrameNode, outer: FrameNode) => {
  for (let at: FrameNode | undefined = node; at; at = at.parent)
    if (at === outer) return true;
  return false;
};

/** What several layers are called while they are dragged. */
export const nameOfGroup = (layers: readonly Layer[]) =>
  layers.length === 1 ? nameOfLayer(layers[0]) : `${layers.length} layers`;

/** Whether two arrangements can be told apart, for an edit that changes nothing. */
const stays = (id: string): NodeCommand[] => [{ type: "move", id, to: id }];

/**
 * Drag the selected layers to another place in the running app, or offset a LayerItem. With Alt
 * copies are dragged. Nothing is written before the release.
 */
export const startMove = (press: Press, layer: Layer) =>
  onceBack(press, layer, (layer) => move(press, layer));
function move(press: Press, layer: Layer) {
  const { view, model, instance, selection } = getState();
  const { layers, revision } = model;
  const ids = selection.includes(layer.id)
    ? outermost(layers, selection)
    : [layer.id];
  const single = ids.length === 1;
  if (single && layer.name === "LayerItem") return startOffset(press, layer);
  const dragged = ids.flatMap((id) => layers.find((l) => l.id === id) ?? []);
  const movable = dragged.every(isLoose);
  const starts = ids.map((id) => {
    const node = nodeOf(id, single ? instance : 0);
    return node ? rectOf(node) : { x: 0, y: 0, width: 0, height: 0 };
  });
  const around = parentOf(layers, layer.id);
  // Those between texts have more places than siblings.
  const siblings =
    single && !(around && textPlaces(layers, around).length)
      ? orderable(layer)
      : [];
  const home = around?.id;
  // Positions from before the drag, so that the siblings that make room do not move the targets.
  const rects = siblings.flatMap((l) => {
    const sibling = l.id === layer.id ? undefined : nodeOf(l.id, instance);
    return sibling ? [rectOf(sibling)] : [];
  });
  const parentNode = nodeOf(layer.id, instance)?.parent;
  const axis = parentNode ? flowAxis(parentNode) : "y";
  const inside = (id: string) =>
    pathTo(layers, id).some((l) => ids.includes(l.id));
  let targets: Target[] | undefined;
  const drag = dragEdit(undefined, true);
  let shown: NodeCommand[] = [];
  let latest = () => {};
  const aim = new Aim(
    ids.flatMap((id) => pathTo(layers, id).map((l) => l.id)),
    () => latest(),
  );

  /** `position` counts the elements in `parent` without those that are dragged. */
  type Found = {
    commands: NodeCommand[];
    parent?: string;
    position?: number;
  };
  function locate(point: Point, copy: boolean, now: boolean): Found {
    targets ??= containersNow(
      layers,
      (layer) =>
        !inside(layer.id) &&
        dragged.every(
          (l) => fits(layers, layer, l) || takesWord(layers, layer, l),
        ),
      around && isLine(around) ? around : undefined,
    ).filter((t) => !inside(t.layer.id));
    const aimed = aim.at(targets, point, now);
    // On a line of text the pointer is easily a bit above or below it.
    const line =
      !copy && around && textPlaces(layers, around).length
        ? targets.find((t) => t.layer.id === home)
        : undefined;
    const target =
      line &&
      within(grown(line.rect, OUT_PX / view.zoom), point) &&
      // Something else on the line can take it.
      !(aimed && pathTo(layers, aimed.layer.id).some((l) => l.id === home))
        ? line
        : aimed;
    const at = target?.layer.id;
    if (!copy && siblings.length > 1 && (!at || at === home)) {
      // The sibling now at this index is where the engine puts the element.
      const position = flowIndex(rects, axis, point);
      const to = siblings[position]?.id;
      const commands: NodeCommand[] =
        to && to !== layer.id ? [{ type: "move", id: layer.id, to }] : [];
      return { commands, parent: home, position };
    }
    if (!target || !at) return { commands: [] };
    const skip = copy ? [] : ids;
    const spot =
      target === line
        ? ontoLine(
            target.items.map((c) => c.rect),
            point,
          )
        : point;
    const { index, position } = slotIn(target, spot, skip, layers);
    const place = { parent: at, index };
    const commands = copy
      ? copyCommands(layers, ids, place)
      : withSpaces(layers, moveCommands(layers, ids, place));
    return { commands, parent: at, position };
  }
  startGesture(press, {
    threshold: 4,
    cursor: "grabbing",
    move: function move(event, dx, dy) {
      latest = () => move(event, dx, dy);
      const name = nameOfGroup(dragged);
      if (!movable) return dragging({ kind: "move", name, at: revision });
      const by = { x: dx / view.zoom, y: dy / view.zoom };
      const copy = event.altKey;
      const point = pointIn(event);
      const { commands, parent, position } = locate(point, copy, isFree(event));
      carry(
        ids,
        revision,
        starts.map((r) => ({ x: r.x + by.x, y: r.y + by.y })),
        copy ? undefined : { from: home, to: parent ?? home },
      );
      if (JSON.stringify(commands) !== JSON.stringify(shown)) {
        shown = commands;
        // The same gesture goes back to where it started, so it stays one step.
        drag.update(commands.length ? commands : stays(layer.id));
      } else drag.touch();
      const { beside } = aim;
      dragging({
        kind: "move",
        name,
        copy,
        at: revision,
        parent: parent === home && !copy ? undefined : parent,
        // Until the app shows the new arrangement, a line does.
        place:
          parent && position !== undefined
            ? { parent, position, skip: copy ? [] : ids }
            : undefined,
        instant: commands.every((c) => c.type === "move"),
        beside: beside && {
          id: beside.target.layer.id,
          text:
            `${beside.after ? "After" : "Before"} ${nameOfLayer(beside.target.layer)}` +
            (beside.since === undefined ? "" : " · hold still to go inside"),
          since: beside.since,
        },
      });
    },
    end: (moved) => {
      aim.stop();
      noDrag();
      if (shown.length) {
        const saved = drag.commit();
        if (shown.some((c) => c.type === "duplicate"))
          void separateCopies(ids, revision, saved);
        return;
      }
      drag.cancel();
      // A press on one of several selected layers was a click after all.
      if (!moved) select(layer.id, instance);
      else if (!movable && layer.depth) void areLoose(ids);
    },
    cancel: () => {
      aim.stop();
      drag.cancel();
      noDrag();
    },
  });
}

export const pickTool = (tool: Tool) => setState({ tool, hovered: "" });
/** A container as it is drawn. An app without Nox gets a plain `div` that looks alike. */
function drawnAs(tool: Tool, width: number, height: number) {
  if (usesNox()) {
    const own = tool === "Stack" ? 'gap="sm"' : `background="${drawn}"`;
    return `<${tool} width={${width}} height={${height}} ${own} />`;
  }
  const own =
    tool === "Stack"
      ? 'display: "flex", flexDirection: "column", gap: 8'
      : 'background: "#d9d9d9"';
  return `<div style={{ ${own}, width: ${width}, height: ${height} }} />`;
}
/** Draw a container on the canvas. It goes where the press was, with the size of the rectangle. */
export function startDraw(press: Press, tool: Tool) {
  const name = usesNox() ? tool : "div";
  const origin = pointIn(press);
  let place = locateInsert(press, name);
  const none = { ...origin, width: 0, height: 0 };
  let rect: Rect = none;
  const done = () => setState({ drag: undefined, tool: undefined });
  startGesture(press, {
    threshold: 3,
    cursor: "crosshair",
    move: (event) => {
      // Right after another edit the canvas may not know its elements yet.
      if (!place?.parent) place = locateInsert(press, name);
      const at = pointIn(event);
      let [dx, dy] = [at.x - origin.x, at.y - origin.y];
      if (event.shiftKey) {
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        [dx, dy] = [side * (Math.sign(dx) || 1), side * (Math.sign(dy) || 1)];
      }
      rect = {
        x: Math.min(origin.x, origin.x + dx),
        y: Math.min(origin.y, origin.y + dy),
        width: Math.abs(dx),
        height: Math.abs(dy),
      };
      setState({
        drag: {
          kind: "draw",
          name,
          rect,
          ...(place?.reason === undefined
            ? { parent: place?.parent, line: place?.line }
            : { parent: place.refused, reason: place.reason }),
        },
      });
    },
    end: (moved) => {
      done();
      if (!place?.parent)
        return notify(
          place?.reason ??
            `Draw inside a container, such as a ${usesNox() ? "Stack or Box" : "div"}.`,
        );
      const size = (length: number) => Math.max(1, Math.round(length));
      const [width, height] = moved
        ? [size(rect.width), size(rect.height)]
        : [100, 100];
      const source = drawnAs(tool, width, height);
      const { parent, index } = place;
      void run(
        { type: "paste", id: parent, index, source },
        { follow: "new", summary: `Draw a ${name}` },
      );
    },
    cancel: done,
  });
}

function startOffset(press: Press, layer: Layer) {
  const { view, instance, model } = getState();
  const { revision } = model;
  if (!editable(layer, "x") || !editable(layer, "y")) return;
  const anchor = String(fieldOf(layer, "anchor")?.value ?? "top-left");
  const start = {
    x: Number(valueNow(layer, "x") ?? 0),
    y: Number(valueNow(layer, "y") ?? 0),
  };
  // Offsets are measured inward from the anchored edges. Negative ones hang outside.
  const sx = anchor.endsWith("right") ? -1 : 1;
  const sy = anchor.startsWith("bottom") ? -1 : 1;
  const node = nodeOf(layer.id, instance);
  const parent = node?.parent;
  const from = node && rectOf(node);
  const around = parent && rectOf(parent);
  const others = [
    ...(around ? [around] : []),
    ...(parent?.children ?? []).filter((c) => c !== node).map(rectOf),
  ];
  /** Distances to the edges of the Layer that the item is anchored to. */
  const distances = (box: Rect): Guide[] => {
    if (!around) return [];
    const guides: Guide[] = [];
    const line = (axis: Axis, a: number, b: number) => {
      const [start, end] = a < b ? [a, b] : [b, a];
      if (end - start >= 1)
        guides.push({
          axis,
          at: axis === "y" ? box.y + box.height / 2 : box.x + box.width / 2,
          start,
          end,
          label: String(Math.round(end - start)),
        });
    };
    if (sx < 0) line("y", right(box), right(around));
    else line("y", around.x, box.x);
    if (sy < 0) line("x", bottom(box), bottom(around));
    else line("x", around.y, box.y);
    return guides;
  };
  const pulled = pulledLines();
  const drag = dragProps(layer.id, `Move ${nameOfLayer(layer)}`);
  const copying = dragEdit(`Copy ${nameOfLayer(layer)}`, true);
  let copied = false;
  startGesture(press, {
    threshold: 4,
    cursor: "grabbing",
    move: (event, dx, dy) => {
      let by = { x: dx / view.zoom, y: dy / view.zoom };
      const guides: Guide[] = [];
      const box = (): Rect => ({
        ...from!,
        x: from!.x + by.x,
        y: from!.y + by.y,
      });
      if (from && !isFree(event)) {
        const snap = snapBox(box(), others, REACH / view.zoom, pulled);
        by = { x: by.x + snap.offset.x, y: by.y + snap.offset.y };
        guides.push(...snap.guides);
      }
      if (from) guides.push(...distances(box()));
      const values = {
        x: Math.round(start.x + sx * by.x),
        y: Math.round(start.y + sy * by.y),
      };
      dragging({ kind: "value", part: "offset" });
      setHint({ label: `X ${values.x}, Y ${values.y}`, guides });
      // Decided once, because the two would be separate steps.
      copied ||= event.altKey && isLoose(layer) && !drag.started();
      if (copied)
        copying.update([
          { type: "duplicate", id: layer.id },
          { type: "set", id: layer.id, name: "x", value: values.x },
          { type: "set", id: layer.id, name: "y", value: values.y },
        ]);
      else drag.update(values);
    },
    end: () => {
      noDrag();
      const saved = (copied ? copying : drag).commit();
      if (copied) void separateCopies([layer.id], revision, saved);
    },
    cancel: () => {
      drag.cancel();
      noDrag();
      copying.cancel();
    },
  });
}

/** Select everything a rectangle touches. With `add` the earlier selection stays. */
export function startMarquee(press: Press, add: boolean, click: () => void) {
  const origin = pointIn(press);
  const { selection } = getState();
  startGesture(press, {
    threshold: 4,
    cursor: "crosshair",
    move: (event) => {
      const at = pointIn(event);
      const rect = {
        x: Math.min(origin.x, at.x),
        y: Math.min(origin.y, at.y),
        width: Math.abs(at.x - origin.x),
        height: Math.abs(at.y - origin.y),
      };
      const found = layersIn(rect);
      selectAll(add ? [...selection, ...found] : found);
      setState({ drag: { kind: "marquee", rect } });
    },
    end: (moved) => {
      setState({ drag: undefined });
      if (!moved) click();
    },
    cancel: () => {
      setState({ drag: undefined });
      selectAll(selection);
    },
  });
}
/**
 * The layers a rectangle means. A container that surrounds the rectangle is what it was drawn in,
 * so its children count. The outermost layer is like a frame and only counts when enclosed.
 */
function layersIn(rect: Rect) {
  const { layers } = getState().model;
  const rects = new Map(
    layers.flatMap((l): [string, Rect][] => {
      const node = isLockedLayer(l.id) ? undefined : nodeOf(l.id);
      const r = node && rectOf(node);
      return r && (r.width || r.height) ? [[l.id, r]] : [];
    }),
  );
  const touched = (list: readonly Layer[]): string[] =>
    list.flatMap((l) => {
      const box = rects.get(l.id);
      if (!box || !overlaps(box, rect)) return [];
      const children = childrenOf(layers, l.id);
      const open = contains(box, rect) || (!l.depth && !contains(rect, box));
      return open && children.length ? touched(children) : [l.id];
    });
  return touched(layers.filter((l) => !l.depth));
}

let nudged: Axis | undefined;
/** Arrow keys reorder along the parent's direction, or offset every selected LayerItem. */
export function nudge(layer: Layer, dx: number, dy: number, large: boolean) {
  // Places are relative to what is there, so wait until a cancelled drag is gone.
  const wait = cancelling();
  if (wait) {
    void wait.then(() => {
      const { selected } = getState();
      const now = layerById(getState(), selected);
      if (now) nudge(now, dx, dy, large);
    });
    return;
  }
  const chosen = getState().selection.flatMap(
    (id) => layerById(getState(), id) ?? [],
  );
  const held = whyHeld(chosen.map((l) => l.id));
  if (held) return notify(held);
  const offset = (layer: Layer): [string, Record<string, number>] => {
    const step = large ? 10 : 1;
    const anchor = String(fieldOf(layer, "anchor")?.value ?? "top-left");
    const next: Record<string, number> = {};
    const add = (name: "x" | "y", delta: number) => {
      const value = Number(valueNow(layer, name) ?? 0) + delta * step;
      if (delta) next[name] = value;
    };
    add("x", anchor.endsWith("right") ? -dx : dx);
    add("y", anchor.startsWith("bottom") ? -dy : dy);
    return [layer.id, next];
  };
  if (chosen.length && chosen.every((l) => l.name === "LayerItem"))
    return void setEach(chosen.map(offset));
  const { layers } = getState().model;
  const container = parentOf(layers, layer.id);
  if (!container && siblingsOf(layers, layer.id).length < 2)
    return notify(
      `${nameOfLayer(layer)} is the outermost layer, so there is nowhere to move it.`,
    );
  // Where nothing is beside it, there is no direction either.
  if (
    container &&
    chosen.length === 1 &&
    siblingsOf(layers, layer.id).length < 2 &&
    !textPlaces(layers, container).length
  )
    return shiftSelection(dx + dy < 0 ? -1 : 1);
  const parent = nodeOf(layer.id)?.parent;
  // Between two versions nothing is measured. The container is the one from before.
  if (parent)
    nudged =
      parent.look.display.includes("grid") && !parent.look.columns.includes(" ")
        ? "y"
        : flowAxis(parent);
  const along = nudged === "x" ? dx : dy;
  if (along) return shiftSelection(along < 0 ? -1 : 1);
  notify(
    `${container ? nameOfLayer(container) : "The screen"} puts what is in it ${nudged === "x" ? "side by side. Press ← or →" : "one below another. Press ↑ or ↓"} to change the order.`,
  );
}
/** Move siblings one place towards the start or the end of their container: the selected ones. */
export function shiftSelection(by: 1 | -1, selection = getState().selection) {
  const { model } = getState();
  if (selection.length) shift(selection, model.revision, by);
}

/** Find where a palette item would land under the pointer, or why it cannot. */
export function locateInsert(
  press: Press,
  name: string,
):
  | { parent: string; index?: number; line?: Rect; reason?: undefined }
  | { parent?: undefined; refused: string; reason: string }
  | undefined {
  const { layers } = getState().model;
  if (fitsRoot(layers, name)) return { parent: ROOT };
  let refusedBy: { refused: string; reason: string } | undefined;
  for (const node of hitPath(press).reverse()) {
    const layer = layers.find((l) => l.id === node.id);
    if (!layer) continue;
    const problem = refusal(layers, layer, name) ?? taken(layers, layer, name);
    if (!problem)
      return { parent: layer.id, ...locateSlot(press, layer, node) };
    refusedBy ??= { refused: layer.id, reason: problem };
  }
  return refusedBy;
}
/** The selection, or its closest ancestor, that accepts a component, or anything at all. */
export function insertTarget(name?: string, selected = getState().selected) {
  const { model } = getState();
  const { layers } = model;
  let layer = layers.find((l) => l.id === selected) ?? layers[0];
  const takes = (layer: Layer) =>
    name ? !refusalOfNew(layers, layer, name) : takesAnyOnce(layers, layer);
  let full: Layer | undefined;
  while (layer) {
    if (takes(layer)) {
      if (!isFull(layers, layer, name)) return layer;
      full ??= layer;
    }
    const home = name && partHome(layers, layer, name);
    if (home) return home;
    layer = parentOf(layers, layer.id)!;
  }
  return full;
}
let taking: {
  layers: readonly Layer[];
  app: unknown;
  known: Map<Layer, boolean>;
};
/** The interface asks after every change of its state. */
function takesAnyOnce(layers: readonly Layer[], layer: Layer) {
  const app = appInfo();
  if (taking?.layers !== layers || taking.app !== app)
    taking = { layers, app, known: new Map() };
  const { known } = taking;
  if (!known.has(layer)) known.set(layer, takesAny(layers, layer));
  return known.get(layer)!;
}
/** Insert next to the selection, or into it. */
export function insertAtSelection(name: string) {
  const { model, selected } = getState();
  const layer = layerById(getState(), selected) ?? model.layers[0];
  return isUnsure(layer)
    ? onceKnown(layer, (id) => insertAt(name, id))
    : insertAt(name, selected);
}
function insertAt(name: string, selected: string) {
  if (fitsRoot(getState().model.layers, name)) return insertShown(ROOT, name);
  const target = insertTarget(name, selected);
  if (!target) {
    const { layers } = getState().model;
    const layer = layers.find((l) => l.id === selected) ?? layers[0];
    notify(
      homeless(layers, name) ??
        (layer && refusalOfNew(layers, layer, name)) ??
        "Select a container first, such as a Stack or Box.",
    );
    return;
  }
  // Next to the selection when it is a direct child, at the end otherwise.
  const { layers } = getState().model;
  let child = layers.find((l) => l.id === selected);
  while (child && parentOf(layers, child.id) !== target)
    child = parentOf(layers, child.id);
  return insertShown(
    target.id,
    name,
    child?.index === undefined ? undefined : child.index + 1,
  );
}

/** Add a Text next to the selection and type into it. Keys pressed meanwhile are not lost. */
export async function insertText() {
  textExpected();
  // The last edit may select something else in a moment.
  await new Promise<void>((resolve) => onSelection(resolve));
  const before = getState().pick;
  const added = await insertAtSelection(usesNox() ? "Text" : "p");
  // What is typed now and the layer are one step.
  const step = added ? getSession().nextStep("undo")?.id : undefined;
  const ready = () => {
    const { selected, model, pick } = getState();
    const node = nodeOf(selected);
    return pick > before && node && layerById(getState(), selected)
      ? model
      : undefined;
  };
  // The canvas shows it a moment after it is saved.
  for (let i = 0; added && i < 500 && !ready(); i++)
    await new Promise((resolve) => setTimeout(resolve, 20));
  const text = textArrived();
  const { selected } = getState();
  if (added && ready())
    startText(selected, "content", { draft: text || undefined, added: step });
  else if (added && text)
    notify(
      `“${text}” was not written, because the canvas does not show the new text yet.`,
      "error",
    );
}
