import type { Layer } from "../../../../tooling/catalog";
import { nodeOf } from "../canvas/dom";
import { isEditable } from "./screens";
import { getState, wholeModel } from "./store";

const isView = (layer: Layer) =>
  /\.view(?:\.[jt]sx?)?$/.test(layer.module ?? "");
/**
 * The component that a page leaves its looks to, such as the view of a page that only loads data.
 * There is little to design on the page itself then. It can be deep in the page, below components
 * of the same file that wait for the data. A view that is not on the canvas, such as that of a
 * dialog, is not meant.
 */
export function viewOfPage(): Layer | undefined {
  const { model, component } = getState();
  if (component) return;
  const view = wholeModel().layers.find(
    (l) => isView(l) && isEditable(l) && nodeOf(l.id),
  );
  if (view) return view;
  // One around something else gives it data, or a place, and shows nothing itself.
  const [only, ...others] = model.layers;
  return only && !others.length && isEditable(only) ? only : undefined;
}
