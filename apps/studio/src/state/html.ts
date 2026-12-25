import {
  expand,
  htmlInfo,
  styleFields,
  type Layer,
  type Model,
  type Property,
  type WireModel,
} from "../../../../tooling/catalog";
import { appProject } from "./app";
import { partName } from "./parts";

/**
 * The members of a `style` object are edited like the properties of a component, under the same
 * names. An attribute of that name keeps it, such as the `width` of an image.
 */
const plainName = (tag: string, name: string) =>
  Object.hasOwn(htmlInfo(tag)?.props ?? {}, name)
    ? partName("style", name)
    : name;
const styleNames: ReadonlySet<string> = new Set(Object.keys(styleFields));
/** The name of a property for a command, which can lead into `style`. */
export const sourceName = (layer: Layer | undefined, name: string) =>
  layer?.html &&
  styleNames.has(name) &&
  !Object.hasOwn(htmlInfo(layer.name)?.props ?? {}, name)
    ? partName("style", name)
    : name;

function lift(layer: Layer): Layer {
  const style = layer.html && layer.fields.find((f) => f.name === "style");
  // Code decides about all of it.
  if (!style || (style.locked && !style.unlock)) return layer;
  const { parts = [], locked, unlock } = style;
  const shared = locked ? { locked, unlock } : undefined;
  const fields = Object.entries(styleFields).map(([own, spec]): Property => {
    const part = parts.find((p) => p.name === own);
    return {
      ...shared,
      ...(part?.locked && { unlock: undefined }),
      ...spec,
      ...part,
      name: plainName(layer.name, own),
    } as Property;
  });
  const others = parts.flatMap((part, index): Property[] =>
    part.name !== undefined && styleNames.has(part.name)
      ? []
      : [
          {
            kind: "text",
            name: partName("style", part.name ?? index),
            locked: part.locked ?? String(part.value),
            line: part.line,
          },
        ],
  );
  return {
    ...layer,
    fields: [...layer.fields.filter((f) => f !== style), ...fields, ...others],
  };
}

/** What an engine sent, the way the inspector and the canvas use it. */
export function readModel(model: WireModel, source: string): Model {
  const all = expand(model, source, {
    lockParts: false,
    project: appProject(),
  });
  return all.layers.some((l) => l.html)
    ? { ...all, layers: all.layers.map(lift) }
    : all;
}
