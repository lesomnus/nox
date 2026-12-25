import type { Layer, Property } from "../../../../tooling/catalog";
import { groupId } from "../state/store";

/** A property of several layers. Without a common value it is `mixed` and has none. */
type Merged = Property & { mixed?: true };
export const isMixed = (field: Property) => !!(field as Merged).mixed;

const optionsOf = (f: Property) => ("options" in f ? f.options?.join() : "");
const alike = (a: Property, b: Property) =>
  a.kind === b.kind &&
  a.tokens === b.tokens &&
  a.unit === b.unit &&
  optionsOf(a) === optionsOf(b);

/** One layer that stands for several. It has the properties that a designer can edit on all. */
export function mergeLayers(layers: readonly Layer[]): Layer {
  const [first, ...rest] = layers;
  if (!rest.length) return first;
  const fields = first.fields.flatMap((field): Merged[] => {
    const others = rest.map((l) => l.fields.find((f) => f.name === field.name));
    const all = [field, ...others];
    if (
      all.some(
        (f) =>
          !f ||
          f.locked ||
          f.parts ||
          f.filled ||
          f.kind === "slot" ||
          !alike(field, f),
      )
    )
      return [];
    if (["breakpoints", "object", "list"].includes(field.kind)) return [];
    // Clearing it has to be possible for every one of them.
    const required = all.some((f) => f!.required);
    const same = all.every((f) => f!.value === field.value);
    return [
      { ...field, required, ...(!same && { value: undefined, mixed: true }) },
    ] as Merged[];
  });
  return { ...first, id: groupId(layers.map((l) => l.id)), fields };
}
