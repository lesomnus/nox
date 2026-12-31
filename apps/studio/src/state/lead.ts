import type { Layer } from "../../../../tooling/catalog";
import { inside, nodeOf, rectOf } from "../canvas/dom";
import { isEditable } from "./screens";
import { getState, isInside, wholeModel, type Rect } from "./store";

const isView = (layer: Layer) =>
  /\.view(?:\.[jt]sx?)?$/.test(layer.module ?? "");
/**
 * The views that a page shows, the outermost first. One can be inside of another, such as that of
 * the tab that is open.
 */
export function viewsOfPage(): Layer[] {
  if (isInside(getState())) return [];
  const names = new Set<string>();
  return wholeModel().layers.filter(
    (l) =>
      isView(l) &&
      !names.has(l.name) &&
      isEditable(l) &&
      nodeOf(l.id) &&
      names.add(l.name),
  );
}
/** The innermost view at a place of the canvas. */
export const viewAt = (at: { x: number; y: number }) =>
  viewsOfPage()
    .map((layer) => ({ layer, rect: rectOf(nodeOf(layer.id)!) }))
    .filter(({ rect }) => inside(rect, at))
    .sort((a, b) => areaOf(a.rect) - areaOf(b.rect))[0]?.layer;
const areaOf = ({ width, height }: Rect) => width * height;
/**
 * The component that a page leaves its looks to, such as the view of a page that only loads data.
 * There is little to design on the page itself then. It can be deep in the page, below components
 * of the same file that wait for the data. A view that is not on the canvas, such as that of a
 * dialog, is not meant.
 */
export function viewOfPage(): Layer | undefined {
  const state = getState();
  if (isInside(state)) return;
  const [view] = viewsOfPage();
  if (view) return view;
  // One around something else gives it data, or a place, and shows nothing itself.
  const [only, ...others] = state.model.layers;
  return only && !others.length && isEditable(only) ? only : undefined;
}
