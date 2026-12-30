import type { Layer, Property } from "../../../../tooling/catalog";
import { childrenOf } from "./tree";

/** The property of its parent that a layer is the value of. */
export const propOf = (layer: Layer | undefined) =>
  layer?.prop ?? layer?.scoped?.prop;
/** Whether elements can be the value of a property. */
export const isSlot = (field: Property) =>
  field.kind === "slot" ||
  !!field.filled ||
  !!(field.kind === "text" && field.slot);
/** The layer that is the value of a property. */
export const filling = (layers: readonly Layer[], layer: Layer, name: string) =>
  childrenOf(layers, layer.id).find((l) => propOf(l) === name);
/** The slots that something can be put into without replacing anything. */
export const emptySlots = (layer: Layer) =>
  layer.fields.filter(
    (f) => isSlot(f) && !f.filled && !f.locked && f.value === undefined,
  );
