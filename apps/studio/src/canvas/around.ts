import type { Layer } from "../../../../tooling/catalog";
import { childrenOf } from "../state/tree";
import { getState, withPending, type Value } from "../state/store";
import { nodeOf, rectOf } from "./dom";
import { toPixels } from "./preview";
import { flowAxis } from "./spacing";

const valueIn = (layer: Layer | undefined, name: string) => {
  const field = layer?.fields.find((f) => f.name === name);
  return field?.locked ? undefined : field?.value;
};
/** Whether two lengths look the same. */
const alike = (a: number, b: number) => Math.abs(a - b) < 0.5;
const attribute = (name: string, value: Value | undefined) =>
  value === undefined
    ? []
    : [
        typeof value === "string" && !/["\\\n]/.test(value)
          ? `${name}="${value}"`
          : `${name}={${JSON.stringify(value)}}`,
      ];

/**
 * A Stack to put around siblings that leaves them where they are: in the direction, with the
 * space and with the alignment they have now.
 */
export function stackAround(targets: readonly Layer[], parent?: Layer) {
  const outer = parent && withPending(parent);
  const nodes = targets.flatMap((l) => nodeOf(l.id) ?? []);
  const container = nodes[0]?.parent;
  const flex = !!container?.look.display.includes("flex");
  const row = container ? flowAxis(container) === "x" : false;
  const rects = nodes.map(rectOf);
  const siblings = parent
    ? childrenOf(getState().model.layers, parent.id).map((l) => l.id)
    : [];
  // Only neighbors tell. What is between two others goes to another place.
  const spaces = rects.slice(1).flatMap((rect, i) => {
    const next = siblings.indexOf(targets[i + 1].id);
    if (next !== siblings.indexOf(targets[i].id) + 1) return [];
    const before = rects[i];
    return row
      ? rect.x - before.x - before.width
      : rect.y - before.y - before.height;
  });
  const names = [row ? "columnGap" : "rowGap", "gap"];
  const own = names
    .map((name) => valueIn(outer, name))
    .find((v) => v !== undefined);
  const look = container?.look[row ? "columnGap" : "rowGap"] || 0;
  const even =
    spaces.length > 0 &&
    spaces[0] >= 0 &&
    spaces.every((s) => alike(s, spaces[0]));
  const space = even ? spaces[0] : look;
  const gap =
    own !== undefined && alike(toPixels(own, "space"), space)
      ? own
      : Number(space.toFixed(2)) || undefined;
  const align = flex ? valueIn(outer, "align") : undefined;
  // Something that takes the free space can only do that in a container that does.
  const fills = (name: string) =>
    targets.some((l) => valueIn(withPending(l), name) === "fill")
      ? "fill"
      : undefined;
  return `<${[
    "Stack",
    ...attribute("direction", row ? "row" : undefined),
    ...attribute("align", align),
    ...attribute("gap", gap),
    ...attribute("width", fills("width")),
    ...attribute("height", fills("height")),
  ].join(" ")} />`;
}
