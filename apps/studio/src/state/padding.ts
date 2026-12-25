import type { Layer } from "../../../../tooling/catalog";
import type { Value } from "./store";

export type Side = "top" | "right" | "bottom" | "left";
export type PaddingMode = "all" | "axes" | "sides";
const axes = { left: "paddingX", right: "paddingX" } as const;
export const sideProps = {
  top: "paddingTop",
  right: "paddingRight",
  bottom: "paddingBottom",
  left: "paddingLeft",
} as const;
export const paddingProps: string[] = [
  "padding",
  "paddingX",
  "paddingY",
  ...Object.values(sideProps),
];
const axisOf = (side: Side) =>
  side in axes ? axes[side as "left"] : "paddingY";

const isSet = (layer: Layer, name: string) => {
  const field = layer.fields.find((f) => f.name === name);
  // Of several layers, some may have it.
  const mixed = !!field && "mixed" in field;
  return mixed || field?.value !== undefined || !!field?.locked;
};

/** The property that decides about one side now. The most specific one wins. */
export const paddingOf = (layer: Layer, side: Side) =>
  [sideProps[side], axisOf(side)].find((name) => isSet(layer, name)) ??
  "padding";

/** How detailed the padding is that a layer has. */
export const paddingMode = (layer: Layer): PaddingMode =>
  Object.values(sideProps).some((name) => isSet(layer, name))
    ? "sides"
    : isSet(layer, "paddingX") || isSet(layer, "paddingY")
      ? "axes"
      : "all";

/**
 * What to write so that fewer properties describe the padding. Sides that differ take the value
 * of the left or the top one. Undefined if code decides about one of them.
 */
export function simplify(
  layer: Layer,
  mode: "all" | "axes",
): Record<string, Value | undefined> | undefined {
  const fields = layer.fields.filter((f) => paddingProps.includes(f.name));
  if (fields.some((f) => f.locked)) return;
  const of = (side: Side) =>
    fields.find((f) => f.name === paddingOf(layer, side))?.value;
  const sides = Object.fromEntries(
    Object.values(sideProps).map((name) => [name, undefined]),
  );
  return mode === "axes"
    ? { ...sides, paddingX: of("left"), paddingY: of("top") }
    : {
        ...sides,
        paddingX: undefined,
        paddingY: undefined,
        padding: of("left"),
      };
}
