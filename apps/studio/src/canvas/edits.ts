import { available, type Layer } from "../../../../tooling/catalog";
import { engine } from "../state/engine";
import {
  getState,
  insert,
  isBusy,
  layerById,
  move,
  notify,
  setProps,
  setState,
  type Value,
} from "../state/store";
import { siblingsOf } from "../state/tree";
import { bottom, hitPath, nodeOf, pointIn, rectOf, right } from "./dom";
import { startGesture } from "./gesture";
import {
  clearPreview,
  isToken,
  nearestToken,
  previewOffset,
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
  setState({ drag: undefined });
};
export const fieldOf = (layer: Layer | undefined, name: string) =>
  layer?.fields.find((f) => f.name === name);
export const editable = (layer: Layer | undefined, name: string) => {
  const field = fieldOf(layer, name);
  return !!field && !field.locked;
};
export const describe = (value: Value) =>
  isToken(value) ? `${value} · ${toPixels(value)}` : String(value);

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
  if (!node || isBusy(getState())) return;
  const { revision } = getState().model;
  const from = rectOf(node);
  const horizontal = !!edge.x && editable(layer, "width");
  const vertical = !!edge.y && editable(layer, "height");
  const rx = horizontal ? edgeRatio(layer.id, node, "x", edge.x) : 1;
  const ry = vertical ? edgeRatio(layer.id, node, "y", edge.y) : 1;
  let values: Record<string, number> = {};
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
      values = {};
      if (horizontal) values.width = Math.max(1, Math.round(width));
      if (vertical) values.height = Math.max(1, Math.round(height));
      previewProps(layer.id, values);
      setState({ drag: { kind: "value", label: "", part: "size", values } });
    },
    end: (moved) => {
      setState({ drag: undefined });
      if (moved) void setProps(layer.id, values, revision);
    },
    cancel: noDrag,
  });
}

/** Drag a gap or a padding region. Tokens step through the token scale. */
export function startSpacing(
  press: Press,
  layer: Layer,
  region: { gap: Axis } | { padding: Side },
  click: () => void,
) {
  if (isBusy(getState())) return;
  const name = "gap" in region ? "gap" : "padding";
  const part = "gap" in region ? "gap" : region.padding;
  const field = fieldOf(layer, name);
  if (!field || field.locked) return click();
  const {
    view,
    model: { revision },
  } = getState();
  const start = toPixels(field.value);
  const token = isToken(field.value);
  const horizontal =
    "gap" in region
      ? region.gap === "x"
      : region.padding === "left" || region.padding === "right";
  const sign =
    "padding" in region && ["right", "bottom"].includes(region.padding)
      ? -1
      : 1;
  let value: Value = field.value ?? 0;
  startGesture(press, {
    cursor: horizontal ? "ew-resize" : "ns-resize",
    move: (event, dx, dy) => {
      const delta = (sign * (horizontal ? dx : dy)) / view.zoom;
      const step = event.shiftKey ? 10 : 1;
      const px = Math.max(0, Math.round((start + delta) / step) * step);
      value = token ? nearestToken(px) : px;
      previewProps(layer.id, { [name]: value });
      setState({
        drag: {
          kind: "value",
          label: describe(value),
          part,
          values: { [name]: value },
        },
      });
    },
    end: (moved) => {
      setState({ drag: undefined });
      if (moved) void setProps(layer.id, { [name]: value }, revision);
      else click();
    },
    cancel: noDrag,
  });
}

const orderable = (layer: Layer) =>
  siblingsOf(getState().model.layers, layer.id).filter(
    (l) => l.reorderGroup && l.reorderGroup === layer.reorderGroup,
  );

/** Drag an element to a new place among its siblings, or offset a LayerItem. */
export function startMove(press: Press, layer: Layer) {
  const { view, model, instance } = getState();
  if (isBusy(getState())) return;
  if (layer.name === "LayerItem") return startOffset(press, layer);
  const node = nodeOf(layer.id, instance);
  const parent = node?.parentElement;
  let to: string | undefined;
  startGesture(press, {
    threshold: 4,
    cursor: "grabbing",
    move: (event, dx, dy) => {
      const siblings = orderable(layer);
      if (!parent || !siblings.length) {
        setState({ drag: { kind: "move", id: layer.id } });
        return;
      }
      const others = siblings.filter((l) => l.id !== layer.id);
      const rects = others.flatMap((l) => {
        const sibling = nodeOf(l.id, instance);
        return sibling ? [rectOf(sibling)] : [];
      });
      const axis = flowAxis(parent);
      const index = flowIndex(rects, axis, pointIn(event));
      previewOffset(layer.id, dx / view.zoom, dy / view.zoom);
      // The sibling now at this index is where the engine puts the element.
      to = siblings[index]?.id;
      setState({
        drag: {
          kind: "move",
          id: layer.id,
          to,
          line: flowLine(parent, rects, axis, index),
        },
      });
    },
    end: (moved) => {
      noDrag();
      if (!moved) return;
      if (!to) {
        if (layer.depth)
          notify(
            "This layer sits next to code that Studio cannot reorder. Move it in the source.",
          );
        return;
      }
      if (getState().model !== model) return;
      void move(layer.id, to);
    },
    cancel: noDrag,
  });
}

function startOffset(press: Press, layer: Layer) {
  const { view, model } = getState();
  if (!editable(layer, "x") || !editable(layer, "y")) return;
  const anchor = String(fieldOf(layer, "anchor")?.value ?? "top-left");
  const start = {
    x: Number(fieldOf(layer, "x")?.value ?? 0),
    y: Number(fieldOf(layer, "y")?.value ?? 0),
  };
  // Offsets are measured inward from the anchored edges and are not negative.
  const sx = anchor.endsWith("right") ? -1 : 1;
  const sy = anchor.startsWith("bottom") ? -1 : 1;
  let values = start;
  startGesture(press, {
    threshold: 4,
    cursor: "grabbing",
    move: (_, dx, dy) => {
      values = {
        x: Math.max(0, Math.round(start.x + (sx * dx) / view.zoom)),
        y: Math.max(0, Math.round(start.y + (sy * dy) / view.zoom)),
      };
      previewProps(layer.id, values);
      setState({
        drag: {
          kind: "value",
          label: `X ${values.x}, Y ${values.y}`,
          part: "offset",
          values,
        },
      });
    },
    end: (moved) => {
      setState({ drag: undefined });
      if (moved) void setProps(layer.id, values, model.revision);
    },
    cancel: noDrag,
  });
}

/** Arrow keys reorder along the parent's direction, or offset a LayerItem. */
export function nudge(layer: Layer, dx: number, dy: number, large: boolean) {
  if (layer.name === "LayerItem") {
    const step = large ? 10 : 1;
    const anchor = String(fieldOf(layer, "anchor")?.value ?? "top-left");
    const next: Record<string, number> = {};
    const add = (name: "x" | "y", delta: number) => {
      const value = Number(fieldOf(layer, name)?.value ?? 0) + delta * step;
      if (delta) next[name] = Math.max(0, value);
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

/** Find where a palette item would land under the pointer. */
export function locateInsert(press: Press, name: string) {
  const state = getState();
  const path = hitPath(press);
  for (const node of path.reverse()) {
    const layer = layerById(state, node.dataset.noxNode!);
    if (!layer?.container || !available(layer.name).includes(name)) continue;
    const children = flowChildren(node).map((c) => c.rect);
    const axis = flowAxis(node);
    const index = engine.insertAt
      ? flowIndex(children, axis, pointIn(press))
      : children.length;
    return {
      parent: layer.id,
      index,
      line: children.length ? flowLine(node, children, axis, index) : undefined,
    };
  }
}
/** The selection, or its closest ancestor, that accepts a component. */
export function insertTarget(name?: string) {
  const { model, selected } = getState();
  const { layers } = model;
  let index = layers.findIndex((l) => l.id === selected);
  if (index < 0) index = 0;
  let depth = Infinity;
  for (let i = index; i >= 0; i--) {
    const layer = layers[i];
    if (!layer || layer.depth >= depth) continue;
    depth = layer.depth;
    if (layer.container && (!name || available(layer.name).includes(name)))
      return layer;
  }
}
export function insertAtSelection(name: string) {
  const target = insertTarget(name);
  if (target) void insert(target.id, name);
  else
    notify(
      name === "LayerItem" || name === "GridItem" || name === "Spacer"
        ? `${name} only fits inside ${{ LayerItem: "a Layer", GridItem: "a Grid", Spacer: "a Stack" }[name]}.`
        : "Select a container first, such as a Stack or Box.",
    );
}
