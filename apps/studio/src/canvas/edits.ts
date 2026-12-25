import type { Layer } from "../../../../tooling/catalog";
import { fits, homeless, refusal } from "../state/nesting";
import {
  cancelling,
  current,
  dragMove,
  dragProps,
  getState,
  insert,
  isLoose,
  layerById,
  move,
  notify,
  original,
  reparent,
  setProps,
  setState,
  type Rect,
  type Value,
} from "../state/store";
import { indexOf, parentOf, siblingsOf, subtreeEnd } from "../state/tree";
import { bottom, hitPath, nodeOf, pointIn, rectOf, right } from "./dom";
import { startGesture } from "./gesture";
import {
  carry,
  clearPreview,
  putDown,
  isToken,
  nearestToken,
  previewProps,
  toPixels,
} from "./preview";
import {
  flowAxis,
  flowChildren,
  flowIndex,
  flowLine,
  type Axis,
  type Side,
} from "./spacing";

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
const describe = (value: Value) =>
  isToken(value, "space")
    ? `${value} · ${toPixels(value, "space")}`
    : String(value);

export type Edge = { x: -1 | 0 | 1; y: -1 | 0 | 1 };

/**
 * How far the grabbed edge moves per pixel of size. A centered element grows
 * in both directions, so its edge covers half the distance.
 */
function edgeRatio(id: string, node: HTMLElement, axis: Axis, sign: number) {
  const name = axis === "x" ? "width" : "height";
  const probe = 10;
  const before = rectOf(node);
  previewProps(id, { [name]: Math.round(before[name]) + probe });
  const after = rectOf(node);
  clearPreview();
  const edge = (r: typeof before) =>
    axis === "x" ? (sign > 0 ? right(r) : r.x) : sign > 0 ? bottom(r) : r.y;
  const ratio = (sign * (edge(after) - edge(before))) / probe;
  return ratio > 0.2 ? ratio : 1;
}

export function startResize(press: Press, layer: Layer, edge: Edge) {
  const { instance, view } = getState();
  const node = nodeOf(layer.id, instance);
  if (!node) return;
  const from = rectOf(node);
  const horizontal = !!edge.x && editable(layer, "width");
  const vertical = !!edge.y && editable(layer, "height");
  const rx = horizontal ? edgeRatio(layer.id, node, "x", edge.x) : 1;
  const ry = vertical ? edgeRatio(layer.id, node, "y", edge.y) : 1;
  const drag = dragProps(layer.id, "Resize");
  startGesture(press, {
    cursor: !vertical
      ? "ew-resize"
      : !horizontal
        ? "ns-resize"
        : edge.x === edge.y
          ? "nwse-resize"
          : "nesw-resize",
    move: (event, dx, dy) => {
      let width = from.width + (dx * edge.x) / view.zoom / rx;
      let height = from.height + (dy * edge.y) / view.zoom / ry;
      if (event.shiftKey && horizontal && vertical) {
        const scale = Math.max(width / from.width, height / from.height);
        width = from.width * scale;
        height = from.height * scale;
      }
      const values: Record<string, number> = {};
      if (horizontal) values.width = Math.max(1, Math.round(width));
      if (vertical) values.height = Math.max(1, Math.round(height));
      drag.update(values);
      setState({ drag: { kind: "value", label: "", part: "size" } });
    },
    end: () => {
      noDrag();
      void drag.commit();
    },
    cancel: () => {
      noDrag();
      drag.cancel();
    },
  });
}

/** Drag a gap or a padding region. Tokens step through the token scale. */
export function startSpacing(
  press: Press,
  layer: Layer,
  region: { gap: Axis } | { padding: Side },
  click: () => void,
) {
  const name = "gap" in region ? "gap" : "padding";
  const part = "gap" in region ? "gap" : region.padding;
  const field = fieldOf(layer, name);
  if (!field || field.locked) return click();
  const { view } = getState();
  const drag = dragProps(layer.id);
  const start = toPixels(field.value, "space");
  const token = isToken(field.value, "space");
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
      const step = event.shiftKey ? 10 : 1;
      const px = Math.max(0, Math.round((start + delta) / step) * step);
      const value = token ? nearestToken(px, "space") : px;
      drag.update({ [name]: value });
      setState({ drag: { kind: "value", label: describe(value), part } });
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
function slotAt(parent: Layer, nodes: Element[], position: number) {
  const { layers } = getState().model;
  const placeOf = (node: Element | undefined) => {
    const id = node?.getAttribute("data-nox-node");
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
function locateSlot(
  press: Press,
  parent: Layer,
  node: Element,
  skip?: Element,
) {
  const children = flowChildren(node).filter((c) => c.node !== skip);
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

/** The innermost container under the pointer that can take a dragged layer. */
function dropParent(press: Press, layer: Layer, node: HTMLElement) {
  const { layers } = getState().model;
  const from = indexOf(layers, node.dataset.noxNode!);
  const end = subtreeEnd(layers, from);
  for (const target of hitPath(press, node).reverse()) {
    const index = indexOf(layers, target.dataset.noxNode!);
    if (index >= from && index < end) continue;
    if (layers[index] && fits(layers, layers[index], layer.name))
      return { parent: layers[index], node: target };
  }
}

/**
 * Drag an element to a new place, or offset a LayerItem. Its siblings make room while it is among
 * them. Another container only shows where the element would go.
 */
export function startMove(press: Press, layer: Layer) {
  const { view, model, instance } = getState();
  if (layer.name === "LayerItem") return startOffset(press, layer);
  const { revision } = model;
  const node = nodeOf(layer.id, instance);
  const home = parentOf(model.layers, layer.id);
  const start = node && rectOf(node);
  const siblings = orderable(layer);
  // Positions from before the drag, so that the siblings that make room do not move the targets.
  const rects = siblings.flatMap((l) => {
    const sibling = l.id === layer.id ? undefined : nodeOf(l.id, instance);
    return sibling ? [rectOf(sibling)] : [];
  });
  const axis = node?.parentElement ? flowAxis(node.parentElement) : "y";
  let order: ReturnType<typeof dragMove> | undefined;
  let place = layer.id;
  let drop: (() => unknown) | undefined;
  const settle = () => {
    order?.cancel();
    order = undefined;
    place = layer.id;
  };
  const show = (rest: { parent?: string; line?: Rect } = {}) =>
    setState({ drag: { kind: "move", name: layer.name, ...rest } });
  startGesture(press, {
    threshold: 4,
    cursor: "grabbing",
    move: (event, dx, dy) => {
      drop = undefined;
      if (!start || !isLoose(layer)) return show();
      carry(
        layer.id,
        revision,
        start.x + dx / view.zoom,
        start.y + dy / view.zoom,
      );
      const moved = nodeOf(current(layer.id, revision), instance);
      const target = moved && dropParent(event, layer, moved);
      const inside = target && original(target.parent.id, revision);
      if (siblings.length > 1 && (!target || inside === home?.id)) {
        // The sibling now at this index is where the engine puts the element.
        const to = siblings[flowIndex(rects, axis, pointIn(event))]?.id;
        if (to && to !== place) {
          order ??= dragMove(layer.id);
          place = to;
          order.update(to);
        }
        return show();
      }
      settle();
      if (!target || !inside) return show();
      const slot = locateSlot(event, target.parent, target.node, moved);
      drop = () => reparent(layer.id, inside, slot.index, revision);
      show({ parent: target.parent.id, line: slot.line });
    },
    end: (moved) => {
      noDrag();
      if (place !== layer.id) return void order?.commit();
      settle();
      if (!moved) return;
      if (drop) void drop();
      else if (!isLoose(layer) && layer.depth)
        notify("Code decides where this layer appears. Move it in the source.");
    },
    cancel: () => {
      noDrag();
      settle();
    },
  });
}

function startOffset(press: Press, layer: Layer) {
  const { view } = getState();
  if (!editable(layer, "x") || !editable(layer, "y")) return;
  const anchor = String(fieldOf(layer, "anchor")?.value ?? "top-left");
  const start = {
    x: Number(fieldOf(layer, "x")?.value ?? 0),
    y: Number(fieldOf(layer, "y")?.value ?? 0),
  };
  // Offsets are measured inward from the anchored edges. Negative ones hang outside.
  const sx = anchor.endsWith("right") ? -1 : 1;
  const sy = anchor.startsWith("bottom") ? -1 : 1;
  const drag = dragProps(layer.id, "Move");
  startGesture(press, {
    threshold: 4,
    cursor: "grabbing",
    move: (_, dx, dy) => {
      const values = {
        x: Math.round(start.x + (sx * dx) / view.zoom),
        y: Math.round(start.y + (sy * dy) / view.zoom),
      };
      drag.update(values);
      const label = `X ${values.x}, Y ${values.y}`;
      setState({ drag: { kind: "value", label, part: "offset" } });
    },
    end: () => {
      noDrag();
      void drag.commit();
    },
    cancel: () => {
      noDrag();
      drag.cancel();
    },
  });
}

/** Arrow keys reorder along the parent's direction, or offset a LayerItem. */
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
  if (layer.name === "LayerItem") {
    const step = large ? 10 : 1;
    const anchor = String(fieldOf(layer, "anchor")?.value ?? "top-left");
    const next: Record<string, number> = {};
    const add = (name: "x" | "y", delta: number) => {
      const value = Number(fieldOf(layer, name)?.value ?? 0) + delta * step;
      if (delta) next[name] = value;
    };
    add("x", anchor.endsWith("right") ? -dx : dx);
    add("y", anchor.startsWith("bottom") ? -dy : dy);
    return void setProps(layer.id, next);
  }
  const parent = nodeOf(layer.id)?.parentElement;
  if (!parent) return;
  const along = flowAxis(parent) === "x" ? dx : dy;
  if (along) shiftLayer(layer, along);
}
/** Move a layer one place among its siblings. */
export function shiftLayer(layer: Layer, by: number) {
  const siblings = orderable(layer);
  const to = siblings[siblings.findIndex((l) => l.id === layer.id) + by];
  if (to) void move(layer.id, to.id);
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
    const layer = layers.find((l) => l.id === node.dataset.noxNode);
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
  void insert(
    target.id,
    name,
    child?.index === undefined ? undefined : child.index + 1,
  );
}
