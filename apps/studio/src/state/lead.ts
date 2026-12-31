import type { Layer, Model } from "../../../../tooling/catalog";
import { nodeOf } from "../canvas/dom";
import { isEditable } from "./screens";

const isView = (layer: Layer) =>
  /\.view(?:\.[jt]sx?)?$/.test(layer.module ?? "");
/** The outermost layers. A fragment draws nothing itself. */
function outer(layers: readonly Layer[]) {
  const found: Layer[] = [];
  let open = 0;
  for (const layer of layers) {
    if (layer.depth > open) continue;
    open = layer.depth;
    if (layer.fragment) open++;
    else found.push(layer);
  }
  return found;
}
/**
 * The component that a page leaves its looks to, such as the view of a page that only loads data.
 * There is little to design on the page itself then.
 */
export function viewOfPage({ layers }: Model): Layer | undefined {
  const own = outer(layers);
  const views = own.filter((l) => isView(l) && isEditable(l));
  // A dialog that is closed is on the canvas nowhere.
  const [view] = [...views.filter((l) => nodeOf(l.id)), ...views];
  if (view) return view;
  const [only, ...others] = own;
  return only && !others.length && layers.length < 4 && isEditable(only)
    ? only
    : undefined;
}
