import {
  infoOf,
  nestingProblem,
  paletteItem,
  type Layer,
} from "../../../../tooling/catalog";
import { childrenOf, parentOf, pathTo } from "./tree";

const props = (layer: Layer) =>
  Object.fromEntries(
    layer.fields.flatMap((f) =>
      f.value === undefined || f.locked ? [] : [[f.name, f.value]],
    ),
  );
/** The component behind a component name or a palette id. */
export const componentOf = (name: string) =>
  paletteItem(name)?.component ?? name;

/** A component that holds a line of text rather than a layout. */
export function isInline({ name }: Layer) {
  const accepts = infoOf(name)?.slots.children?.accepts;
  return (
    Array.isArray(accepts) &&
    accepts.includes("text") &&
    !accepts.includes("Stack")
  );
}

/** Why a component cannot go into a layer, or undefined when it can. */
export function refusal(
  layers: readonly Layer[],
  parent: Layer,
  name: string,
): string | undefined {
  const component = componentOf(name);
  const ancestors = pathTo(layers, parent.id).map((l) => ({
    name: l.name,
    props: props(l),
  }));
  const problem = nestingProblem(component, ancestors);
  if (problem) return problem;
  if (!parent.container)
    return `Code controls what is inside this ${parent.name}.`;
  // Possible in code, but a designer adding text means a new line of it.
  if (isInline(parent) && (component === "Text" || parent.name === "Text"))
    return `${parent.name} holds a single line of text.`;
}
/** The plain containers, which can stand in for each other. */
export const boxes = ["Stack", "Grid", "Box"] as const;
/** Whether a container can become another kind where it is and with what it holds. */
export function canBecome(
  layers: readonly Layer[],
  layer: Layer,
  name: Layer["name"],
) {
  if (!boxes.some((b) => b === layer.name) || layer.name === name) return false;
  const parent = parentOf(layers, layer.id);
  // The way to it is all that counts.
  const next = pathTo(layers, layer.id).map((l) =>
    l === layer ? { ...l, name } : l,
  );
  const self = next.find((l) => l.id === layer.id)!;
  return (
    (!parent || !refusal(layers, parent, name)) &&
    // Many children are often of a few kinds.
    [...new Set(childrenOf(layers, layer.id).map((c) => c.name))].every(
      (child) => !refusal(next, self, child),
    )
  );
}
export const fits = (layers: readonly Layer[], parent: Layer, name: string) =>
  !refusal(layers, parent, name);

/** Why nothing on the screen can hold a component, or undefined. */
export function homeless(layers: readonly Layer[], name: string) {
  if (layers.some((l) => fits(layers, l, name))) return undefined;
  const component = componentOf(name);
  const parents = infoOf(component)?.parents;
  return parents
    ? `${component} belongs directly inside ${parents.join(" or ")}. Add that first.`
    : "This screen has no container for it.";
}
