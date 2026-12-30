import type { Layer, Value as AnyValue } from "../../../../tooling/catalog";
import {
  fieldOf,
  nameOfAlign,
  planAlign,
  type Alignment,
  type Shown,
  type ShownChild,
} from "../state/align";
import { isHiddenLayer } from "../state/aside";
import {
  canvasSettles,
  consented,
  explain,
  getState,
  layerById,
  nameIn,
  nameOfLayer,
  notify,
  potentialLayers,
  setEach,
  summaryOf,
} from "../state/store";
import { childrenOf, parentOf } from "../state/tree";
import { valid } from "../source/value";
import { holderIn, nodeOf, rectOf } from "./dom";
import type { FrameNode } from "./mirror";
import { flowAxis, flowChildren, spacingRegions } from "./spacing";

/** The place for what is in an element, from left to right. */
function insideOf(node: FrameNode) {
  const { x, width } = rectOf(node);
  const { border, padding } = node.look;
  const from = x + border.left + padding.left;
  const to = x + width - border.right - padding.right;
  return { from, width: to - from };
}
const isInline = (node: FrameNode) => node.look.display.startsWith("inline");
function childOf(node: FrameNode, around: FrameNode): ShownChild {
  const { look } = node;
  const inside = insideOf(around);
  const box = rectOf(node);
  const { maxWidth = "none" } = look.paint?.layout ?? {};
  return {
    display: look.display,
    placed: look.position === "absolute" || look.position === "fixed",
    fills: maxWidth === "none" && box.width >= inside.width - 1,
    words:
      node.texts.length > 0 ||
      (node.children.length > 0 && node.children.every(isInline)),
    textAlign: look.paint?.textAlign,
    from: box.x - inside.from,
  };
}

/** What the canvas shows of a container, or nothing while it is between two versions. */
function shownOf(parent: Layer): Shown | undefined {
  const own = nodeOf(parent.id);
  if (!own) return;
  const node = holderIn(own);
  const { display, direction, columnGap, rowGap } = node.look;
  const sideways = flowAxis(node) === "x";
  const size = sideways ? "width" : "height";
  const { padding } = spacingRegions(node);
  const taken = padding
    .filter(({ side }) => (side === "left" || side === "right") === sideways)
    .reduce((sum, { rect }) => sum + rect[size], 0);
  const { border } = node.look;
  const lines = sideways
    ? border.left + border.right
    : border.top + border.bottom;
  const rects = flowChildren(node).map(({ rect }) => rect[size]);
  const used =
    rects.reduce((sum, length) => sum + length, 0) +
    Math.max(0, rects.length - 1) * (sideways ? columnGap : rowGap);
  const room = node.box[size] - lines - taken - used;
  return {
    ...{ display, direction, room },
    text: node.texts.length > 0,
    textAlign: node.look.paint?.textAlign,
    children: Object.fromEntries(
      childrenOf(potentialLayers(), parent.id).flatMap(({ id }) => {
        const child = nodeOf(id);
        return child ? [[id, childOf(child, node)]] : [];
      }),
    ),
  };
}

/** Layers that hold others and take their width from what is around them, and how wide they are. */
function wide(ids: readonly string[]) {
  const { model } = getState();
  return ids.flatMap((id) => {
    const layer = layerById(getState(), id);
    const width = nodeOf(id)?.box.width;
    return layer &&
      width &&
      childrenOf(model.layers, id).length &&
      widthOf(layer)?.value === undefined
      ? [{ id, width, revision: model.revision }]
      : [];
  });
}
const widthOf = (layer: Layer) =>
  fieldOf(layer, "width") ?? fieldOf(layer, "style/width");
/**
 * What is aligned is only as wide as what is in it, which looks as if a page broke. Tells of it once
 * the canvas shows that, with the way back to the full width.
 */
async function tellNarrow(before: ReturnType<typeof wide>, note?: string) {
  if (!before.length || !(await canvasSettles())) return;
  const { revision } = getState().model;
  const narrow = before.flatMap(({ id, width, revision: from }) => {
    const layer = layerById(getState(), nameIn(id, from, revision));
    const now = layer && nodeOf(layer.id)?.box.width;
    return layer && now && now < width - 1 ? [layer] : [];
  });
  if (!narrow.length) return;
  const full = narrow.flatMap((layer): [string, Record<string, AnyValue>][] => {
    const field = widthOf(layer);
    const value = ["fill", "100%"].find((v) => field && valid(field, v));
    return field && value && field.locked === undefined
      ? [[layer.id, { [field.name]: value }]]
      : [];
  });
  const text = `${
    narrow.length > 1
      ? `${narrow.length} layers are only as wide as what is in them now.`
      : `${nameOfLayer(narrow[0])} is only as wide as what is in it now.`
  }`;
  explain(
    [note, text].filter(Boolean).join(" "),
    full.length
      ? { label: "Fill", run: () => setEach(full, revision) }
      : undefined,
  );
}

/** Aligns the selection in its container, or says why the container cannot do that. */
export async function align(alignment: Alignment) {
  const plan = (ids: readonly string[]) =>
    planAlign(potentialLayers(), ids, alignment, shownOf, isHiddenLayer);
  const { selection } = getState();
  if (!selection.length) return;
  const first = plan(selection);
  if ("reason" in first) return notify(first.reason);
  const said = summaryOf(nameOfAlign(alignment), selection);
  // Those that change, and not the selection, may be on the screen more than once.
  const ids = first.set.map(([id]) => id);
  const { layers } = getState().model;
  const before =
    alignment.axis === "x" && alignment.to !== "between"
      ? wide(
          ids.some((id) => selection.includes(id))
            ? selection
            : childrenOf(layers, parentOf(layers, selection[0])?.id ?? "").map(
                ({ id }) => id,
              ),
        )
      : [];
  await consented(ids, false, said, async (now) => {
    const names = new Map(ids.map((id, i) => [id, now[i]]));
    const saved = await setEach(
      first.set.map(([id, values]) => [
        names.get(id) ?? id,
        values as Record<string, AnyValue>,
      ]),
      getState().model.revision,
    );
    if (saved && first.note) notify(first.note);
    if (saved) void tellNarrow(before, first.note);
    return saved;
  });
}
