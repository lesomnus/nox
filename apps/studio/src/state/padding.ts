import type { Layer } from "../../../../tooling/catalog";
import { hasSeveral, sideOf } from "./shorthand";
import { spotFor, type Side } from "./spacing";
import type { Value } from "./store";

export type { Side };
export type PaddingMode = "all" | "axes" | "sides";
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
const isSet = (layer: Layer, name: string) => {
  const field = layer.fields.find((f) => f.name === name);
  // Of several layers, some may have it.
  const mixed = !!field && "mixed" in field;
  return mixed || field?.value !== undefined || !!field?.locked;
};

const valueOf = (layer: Layer, name: string) =>
  layer.fields.find((f) => f.name === name)?.value as Value | undefined;
/** How detailed the padding is that a layer has. */
export function paddingMode(layer: Layer): PaddingMode {
  const all = valueOf(layer, "padding");
  // The values of an axis are its start and its end.
  const ends = ["paddingX", "paddingY"].map((name) => valueOf(layer, name));
  if (
    Object.values(sideProps).some((name) => isSet(layer, name)) ||
    ends.some(hasSeveral) ||
    sideOf(all, "Top") !== sideOf(all, "Bottom") ||
    sideOf(all, "Left") !== sideOf(all, "Right")
  )
    return "sides";
  return isSet(layer, "paddingX") || isSet(layer, "paddingY") || hasSeveral(all)
    ? "axes"
    : "all";
}
/**
 * Whether the `style` of a component says all of its padding. Its properties would do nothing.
 */
export const isStyled = (
  layer: Layer,
  name: string,
  props: readonly string[],
) => {
  const style = layer.fields.find((f) => f.name === `style/${name}`);
  return (
    !!style &&
    style.utility === undefined &&
    (style.value !== undefined || style.locked !== undefined) &&
    !props.some((prop) => isSet(layer, prop))
  );
};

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
  const of = (side: Side) => {
    const { name } = spotFor({ ...layer, fields }, { padding: side });
    const value = valueOf(layer, name);
    // The two values of an axis are the start and the end.
    if (/[XY]$/.test(name) && hasSeveral(value)) return sideOf(value, "Top");
    return sideOf(value, side[0].toUpperCase() + side.slice(1));
  };
  const several = hasSeveral(valueOf(layer, "padding"));
  const sides = Object.fromEntries(
    Object.values(sideProps).map((name) => [name, undefined]),
  );
  return mode === "axes"
    ? {
        ...sides,
        ...(several && { padding: undefined }),
        paddingX: of("left"),
        paddingY: of("top"),
      }
    : {
        ...sides,
        paddingX: undefined,
        paddingY: undefined,
        padding: of("left"),
      };
}
