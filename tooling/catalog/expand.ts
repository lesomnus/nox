import type { PropField } from "./fields";
import { htmlInfo } from "./html";
import { fieldsOf, infoOf } from "./index";
import type { Project } from "./project";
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
  {
    lockParts = true,
    project,
  }: { lockParts?: boolean; project?: Project } = {},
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
    const info = infoOf(layer.name);
    const props = layer.html
      ? htmlInfo(layer.name)?.props
      : info && fieldsOf(info);
    const known = layer.local || layer.external || layer.fragment ? {} : props;
    const own =
      layer.project && project?.components.find((c) => c.id === layer.project);
    const described = own
      ? new Map(own.fields.map((f) => [f.name, f]))
      : undefined;
    const present = new Map(layer.fields.map((f) => [f.name, f]));
    return {
      ...layer,
      opening: source.slice(layer.start, layer.openingEnd),
      fields: [
        ...layer.fields
          .filter((f) => !known || !Object.hasOwn(known, f.name))
          .map((f) => property(f, described?.get(f.name), f.name, layer)),
        ...Object.entries(known ?? {}).map(([name, spec]) =>
          property(present.get(name), spec, name, layer),
        ),
      ],
    };
  });
  const { revision, file, problems } = model;
  return { revision, file, layers, ...(problems && { problems }) };
}
