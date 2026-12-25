import type { PropField } from "./fields";
import { htmlInfo } from "./html";
import { infoOf } from "./index";
import type {
  Layer,
  Model,
  Property,
  WireLayer,
  WireModel,
  WireProperty,
} from "./model";

/** Adds what the source and the catalog already say to the model of an engine. */
export function expand(
  model: WireModel,
  source: string,
  // An editor that shows `parts` can turn this off.
  { lockParts = true }: { lockParts?: boolean } = {},
): Model {
  const property = (
    field: WireProperty | undefined,
    spec: PropField | undefined,
    name: string,
    layer: WireLayer,
  ): Property => {
    const full = { ...spec, ...field, name } as Property;
    if (!field && layer.locked) {
      full.locked = layer.locked;
      if (layer.scope) full.unlock = layer.scope;
    }
    // Editors that only know scalars show the source, as they always did.
    if (lockParts && full.parts) full.locked ??= full.source;
    return full;
  };
  const layers = model.layers.map((layer): Layer => {
    const props = (layer.html ? htmlInfo : infoOf)(layer.name)?.props;
    const known = layer.local || layer.external || layer.fragment ? {} : props;
    const present = new Map(layer.fields.map((f) => [f.name, f]));
    return {
      ...layer,
      opening: source.slice(layer.start, layer.openingEnd),
      fields: [
        ...layer.fields
          .filter((f) => !known || !Object.hasOwn(known, f.name))
          .map((f) => property(f, undefined, f.name, layer)),
        ...Object.entries(known ?? {}).map(([name, spec]) =>
          property(present.get(name), spec, name, layer),
        ),
      ],
    };
  });
  const { revision, file, problems, empty } = model;
  return {
    revision,
    file,
    layers,
    ...(empty && { empty }),
    ...(problems && { problems }),
  };
}
