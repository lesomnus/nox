import type { Layer, PropField } from "../../../../tooling/catalog";
import type { Marker } from "../frame/given";

const words = (name: string) =>
  name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/^./, (first) => first.toUpperCase());

/** A value that the type takes, for a property that has to be there. */
function sampleOf(name: string, field: PropField): unknown {
  if (field.default !== undefined) return field.default;
  switch (field.kind) {
    case "text":
      return words(name);
    case "number":
    case "space":
      return (
        field.allowed?.[0] ?? Math.max(1, field.min ?? field.limits?.min ?? 1)
      );
    case "choice":
      return field.options[0];
    case "boolean":
      return false;
    case "color":
      return "currentcolor";
    case "list":
      return [];
    case "object": {
      const { variants } = field;
      const [first] = variants?.cases ?? [];
      return {
        ...samplesOf(first?.fields ?? field.fields),
        ...(variants && first && { [variants.by]: first.value }),
      };
    }
    case "function":
      return { $nox: "function" } satisfies Marker;
    case "slot":
      return { $nox: "slot", name } satisfies Marker;
    default:
      return undefined;
  }
}
const samplesOf = (fields: Readonly<Record<string, PropField>>) =>
  Object.fromEntries(
    Object.entries(fields)
      .filter(([, field]) => field.required)
      .map(([name, field]) => [name, sampleOf(name, field)]),
  );

/**
 * What a component gets when it is shown by itself and the canvas does not know what this use of it
 * gets: the values that are written in the file, and one for everything else that it needs.
 */
export function sampleProps(layer: Layer): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  let text: unknown;
  for (const field of layer.fields) {
    const { name, value, locked, parts, required } = field;
    const known = locked === undefined && !parts ? value : undefined;
    if (/^content(\.\d+)?$/.test(name)) text ??= known;
    else if (known !== undefined) props[name] = known;
    else if (required) props[name] = sampleOf(name, field);
  }
  if (text !== undefined) props.children = text;
  else if (layer.container)
    props.children = { $nox: "slot", name: "children" } satisfies Marker;
  return props;
}
