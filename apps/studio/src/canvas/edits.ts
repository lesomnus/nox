import type { Layer, NodeCommand } from "../../../../tooling/catalog";
import { copyCommands, moveCommands, shiftCommands } from "../state/arrange";
import { fits, homeless, refusal } from "../state/nesting";
import {
  areLoose,
  cancelling,
  dragEdit,
  dragProps,
  getState,
  isLoose,
  layerById,
  move,
  notify,
  pendingValues,
  withPending,
  run,
  select,
  selectAll,
  setEach,
  setState,
  type Guide,
  type Rect,
  type Value,
} from "../state/store";
import { insertShown } from "../state/overlays";
import {
  childrenOf,
  outermost,
  parentOf,
  pathTo,
  siblingsOf,
} from "../state/tree";
import { paddingOf } from "../state/padding";
import {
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
import { startGesture } from "./gesture";
import type { FrameNode } from "./mirror";
import {
  carry,
  clearPreview,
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
  type Side,
} from "./spacing";

type Point = { x: number; y: number };
type Press = { clientX: number; clientY: number };
const noDrag = () => {
  clearPreview();
  putDown();
  setState({ drag: undefined });
};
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

export function startResize(press: Press, layer: Layer, edge: Edge) {
  const { instance, view } = getState();
  const node = nodeOf(layer.id, instance);
  if (!node) return;
  const from = rectOf(node);
  const horizontal = !!edge.x && editable(layer, "width");
  const vertical = !!edge.y && editable(layer, "height");
  let [rx, ry] = [1, 1];
  let snapX = sizeSnapper(node, "x", edge.x, rx);
  let snapY = sizeSnapper(node, "y", edge.y, ry);
  let latest: (() => void) | undefined;
  // The frame answers in a moment. What was dragged until then is done over.
  const known = Promise.all([
    horizontal ? edgeRatio(layer.id, node, "x", edge.x) : 1,
    vertical ? edgeRatio(layer.id, node, "y", edge.y) : 1,
  ]).then((ratios) => {
    if (ratios[0] === rx && ratios[1] === ry) return;
    [rx, ry] = ratios;
    snapX = sizeSnapper(node, "x", edge.x, rx);
    snapY = sizeSnapper(node, "y", edge.y, ry);
    latest?.();
  });
  const drag = dragProps(layer.id, "Resize");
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
      if (horizontal) values.width = Math.max(1, Math.round(width));
      if (vertical) values.height = Math.max(1, Math.round(height));
      drag.update(values);
      setState({ drag: { kind: "value", label: "", part: "size", guides } });
    },
    end: () => {
      void known.then(() => {
        noDrag();
        void drag.commit();
      });
    },
    cancel: () => {
      latest = undefined;
      noDrag();
      drag.cancel();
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
 * screen. A token stays a token, and Shift turns pixels into one.
 */
export function startSpacing(
  press: Press,
  layer: Layer,
  region: { gap: Axis } | { padding: Side },
  click: () => void,
) {
  const name =
    "gap" in region ? "gap" : paddingOf(withPending(layer), region.padding);
  const part = "gap" in region ? "gap" : region.padding;
  const field = fieldOf(layer, name);
  if (!field || field.locked) return click();
  const { view } = getState();
  const drag = dragProps(layer.id);
  const value = valueNow(layer, name);
  const start = toPixels(value, "space");
  const token = isToken(value, "space");
  const elsewhere = spacingElsewhere(
    layer.id,
    "gap" in region ? "gap" : "padding",
  );
  const tokens = tokensOf("space").map((name) => ({
    name,
    px: toPixels(name, "space"),
  }));
  const horizontal =
    "gap" in region
      ? region.gap === "x"
      : region.padding === "left" || region.padding === "right";
  const sign =
    "padding" in region && ["right", "bottom"].includes(region.padding)
      ? -1
      : 1;
  startGesture(press, {
    cursor: horizontal ? "ew-resize" : "ns-resize",
    move: (event, dx, dy) => {
      const delta = (sign * (horizontal ? dx : dy)) / view.zoom;
      let px = Math.max(0, Math.round(start + delta));
      const free = isFree(event);
      if (!free)
        px =
          nearest([...tokens, ...elsewhere], (s) => s.px - px, 1.5)?.px ?? px;
      const named = !free && (token || event.shiftKey);
      const value = named ? nearestToken(px, "space") : px;
      const shown = named ? toPixels(value, "space") : px;
      const near = tokens.find((t) => t.px === px);
      drag.update({ [name]: value });
      setState({
        drag: {
          kind: "value",
          label:
            near && !named && !free
              ? `${px} · Shift for ${near.name}`
              : describe(value),
          part,
          equal: elsewhere.find((s) => s.px === shown)?.rects,
        },
      });
    },
    end: (moved) => {
      noDrag();
      if (moved) void drag.commit();
      else click();
    },
    cancel: () => {
      noDrag();
      drag.cancel();
    },
  });
}

const orderable = (layer: Layer) =>
  siblingsOf(getState().model.layers, layer.id).filter(
    (l) => l.reorderGroup && l.reorderGroup === layer.reorderGroup,
  );

/** Turn a position among DOM children into one among the JSX elements. */
export function slotAt(
  parent: Layer,
  nodes: readonly FrameNode[],
  position: number,
) {
  const { layers } = getState().model;
  const placeOf = (node: FrameNode | undefined) => {
    const id = node?.id;
    const layer = id ? layers.find((l) => l.id === id) : undefined;
    return layer && parentOf(layers, layer.id)?.id === parent.id
      ? layer.index
      : undefined;
  };
  if (position === nodes.length) return undefined;
  const next = placeOf(nodes[position]);
  if (next !== undefined) return next;
  // The neighbor is a plain element or comes from an expression.
  for (let i = position - 1; i >= 0; i--) {
    const before = placeOf(nodes[i]);
    if (before !== undefined) return before + 1;
  }
  return position ? undefined : 0;
}
/** Where a point falls inside a container, for a line and an insertion. */
function locateSlot(press: Press, parent: Layer, node: FrameNode) {
  node = holderIn(node);
  const children = flowChildren(node);
  const rects = children.map((c) => c.rect);
  const axis = flowAxis(node);
  const position = flowIndex(rects, axis, pointIn(press));
  return {
    index: slotAt(
      parent,
      children.map((c) => c.node),
      position,
    ),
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
  children: { node: FrameNode; rect: Rect }[];
};
/**
 * The containers of the active frame before a drag. The app shows every position of the drag, so
 * what is under the pointer keeps moving. Places are found in the arrangement from the start.
 */
function containersNow(): Target[] {
  const { layers } = getState().model;
  return (dom.link?.mirror?.nodes ?? []).flatMap((node) => {
    const layer = node.id && layers.find((l) => l.id === node.id);
    if (!layer || !layer.container) return [];
    const holder = holderIn(node);
    return [
      {
        layer,
        node: holder,
        clips: clipsOf(node),
        rect: rectOf(node),
        axis: flowAxis(holder),
        children: flowChildren(holder),
      },
    ];
  });
}
/** Where a point falls among the children a container had, without those being dragged. */
function slotIn(
  { layer, node, children, axis }: Target,
  point: Point,
  skip: readonly string[],
) {
  const rest = children.filter((c) => !skip.includes(c.node.id ?? ""));
  const rects = rest.map((c) => c.rect);
  const position = flowIndex(rects, axis, point);
  return {
    index: slotAt(
      layer,
      rest.map((c) => c.node),
      position,
    ),
    line: rects.length ? flowLine(node, rects, axis, position) : undefined,
  };
}

/** What several layers are called while they are dragged. */
export const nameOfGroup = (layers: readonly Layer[]) =>
  layers.length === 1 ? layers[0].name : `${layers.length} layers`;

/** Whether two arrangements can be told apart, for an edit that changes nothing. */
const stays = (id: string): NodeCommand[] => [{ type: "move", id, to: id }];

/**
 * Drag the selected layers to another place in the running app, or offset a LayerItem. With Alt
 * copies are dragged. Nothing is written before the release.
 */
export function startMove(press: Press, layer: Layer) {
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
  const home = parentOf(layers, layer.id)?.id;
  const siblings = single ? orderable(layer) : [];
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
  const drag = dragEdit();
  let shown: NodeCommand[] = [];

  function locate(point: Point, copy: boolean) {
    targets ??= containersNow().filter(
      (t) =>
        !inside(t.layer.id) &&
        dragged.every((l) => fits(layers, t.layer, l.name)),
    );
    // Later containers are inside earlier ones or painted above them.
    const target = targets
      .filter(
        (t) => within(t.rect, point) && t.clips.every((c) => within(c, point)),
      )
      .at(-1);
    const at = target?.layer.id;
    if (!copy && siblings.length > 1 && (!at || at === home)) {
      // The sibling now at this index is where the engine puts the element.
      const to = siblings[flowIndex(rects, axis, point)]?.id;
      const commands: NodeCommand[] =
        to && to !== layer.id ? [{ type: "move", id: layer.id, to }] : [];
      return { commands, parent: undefined };
    }
    if (!target || !at) return { commands: [], parent: undefined };
    const slot = slotIn(target, point, copy ? [] : ids);
    const place = { parent: at, index: slot.index };
    const commands = copy
      ? copyCommands(layers, ids, place)
      : moveCommands(layers, ids, place);
    return {
      commands,
      parent: at === home && !copy ? undefined : at,
    };
  }
  startGesture(press, {
    threshold: 4,
    cursor: "grabbing",
    move: (event, dx, dy) => {
      const name = nameOfGroup(dragged);
      // Alt lets clicks through to the app, but this turned out to be a drag.
      if (getState().passing) setState({ passing: false });
      if (!movable)
        return setState({ drag: { kind: "move", name, at: revision } });
      const by = { x: dx / view.zoom, y: dy / view.zoom };
      carry(
        ids,
        revision,
        starts.map((r) => ({ x: r.x + by.x, y: r.y + by.y })),
      );
      const copy = event.altKey;
      const { commands, parent } = locate(pointIn(event), copy);
      if (JSON.stringify(commands) !== JSON.stringify(shown)) {
        shown = commands;
        // The same gesture goes back to where it started, so it stays one step.
        drag.update(commands.length ? commands : stays(layer.id));
      }
      setState({
        drag: {
          kind: "move",
          name,
          copy,
          at: revision,
          parent,
        },
      });
    },
    end: (moved, event) => {
      noDrag();
      if (shown.length) return void drag.commit();
      drag.cancel();
      // A press on one of several selected layers was a click after all.
      if (!moved) event.altKey || select(layer.id, instance);
      else if (!movable && layer.depth) void areLoose(ids);
    },
    cancel: () => {
      noDrag();
      drag.cancel();
    },
  });
}

function startOffset(press: Press, layer: Layer) {
  const { view, instance } = getState();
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
  const drag = dragProps(layer.id, "Move");
  const copying = dragEdit("Copy a layer");
  let copied = false;
  startGesture(press, {
    threshold: 4,
    cursor: "grabbing",
    move: (event, dx, dy) => {
      if (getState().passing) setState({ passing: false });
      let by = { x: dx / view.zoom, y: dy / view.zoom };
      const guides: Guide[] = [];
      const box = (): Rect => ({
        ...from!,
        x: from!.x + by.x,
        y: from!.y + by.y,
      });
      if (from && !isFree(event)) {
        const snap = snapBox(box(), others, REACH / view.zoom);
        by = { x: by.x + snap.offset.x, y: by.y + snap.offset.y };
        guides.push(...snap.guides);
      }
      if (from) guides.push(...distances(box()));
      const values = {
        x: Math.round(start.x + sx * by.x),
        y: Math.round(start.y + sy * by.y),
      };
      // Decided once, because the two would be separate steps.
      copied ||= event.altKey && isLoose(layer) && !drag.started();
      if (copied)
        copying.update([
          { type: "duplicate", id: layer.id },
          { type: "set", id: layer.id, name: "x", value: values.x },
          { type: "set", id: layer.id, name: "y", value: values.y },
        ]);
      else drag.update(values);
      const label = `X ${values.x}, Y ${values.y}`;
      setState({ drag: { kind: "value", label, part: "offset", guides } });
    },
    end: () => {
      noDrag();
      void (copied ? copying : drag).commit();
    },
    cancel: () => {
      noDrag();
      drag.cancel();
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
      const node = nodeOf(l.id);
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
  const parent = nodeOf(layer.id)?.parent;
  if (!parent) return;
  const along = flowAxis(parent) === "x" ? dx : dy;
  if (along) shiftSelection(along < 0 ? -1 : 1);
}
/** Move the selected siblings one place towards the start or the end of their container. */
export function shiftSelection(by: 1 | -1) {
  const { selection, model } = getState();
  const layer = layerById(getState(), selection[0] ?? "");
  if (selection.length === 1 && layer) return shiftLayer(layer, by);
  const commands = shiftCommands(model.layers, selection, by);
  if (commands.length)
    void run(commands, { summary: `Move ${selection.length} layers` });
}
/** Move a layer one place among its siblings. */
export function shiftLayer(layer: Layer, by: number) {
  const siblings = orderable(layer);
  const to = siblings[siblings.findIndex((l) => l.id === layer.id) + by];
  if (to) return void move(layer.id, to.id);
  // Comments and code between siblings split them into groups, which a drag also crosses.
  const { layers } = getState().model;
  if (!isLoose(layer) && siblingsOf(layers, layer.id).length > 1)
    return void areLoose([layer.id]);
  const commands = shiftCommands(layers, [layer.id], by < 0 ? -1 : 1);
  if (commands.length) void run(commands, { summary: "Move a layer" });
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
  let refusedBy: { refused: string; reason: string } | undefined;
  for (const node of hitPath(press).reverse()) {
    const layer = layers.find((l) => l.id === node.id);
    if (!layer) continue;
    const problem = refusal(layers, layer, name);
    if (!problem)
      return { parent: layer.id, ...locateSlot(press, layer, node) };
    refusedBy ??= { refused: layer.id, reason: problem };
  }
  return refusedBy;
}
/** The selection, or its closest ancestor, that accepts a component. */
export function insertTarget(name = "Text") {
  const { model, selected } = getState();
  const { layers } = model;
  let layer = layers.find((l) => l.id === selected) ?? layers[0];
  while (layer && !fits(layers, layer, name))
    layer = parentOf(layers, layer.id)!;
  return layer as Layer | undefined;
}
/** Insert next to the selection. */
export function insertAtSelection(name: string) {
  const target = insertTarget(name);
  if (!target) {
    const { layers, selected } = { ...getState(), ...getState().model };
    const layer = layers.find((l) => l.id === selected) ?? layers[0];
    notify(
      homeless(layers, name) ??
        (layer && refusal(layers, layer, name)) ??
        "Select a container first, such as a Stack or Box.",
    );
    return;
  }
  // Next to the selection when it is a direct child, at the end otherwise.
  const { layers } = getState().model;
  let child = layers.find((l) => l.id === getState().selected);
  while (child && parentOf(layers, child.id) !== target)
    child = parentOf(layers, child.id);
  void insertShown(
    target.id,
    name,
    child?.index === undefined ? undefined : child.index + 1,
  );
}
