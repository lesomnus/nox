import type { PropField } from "./fields";
import { htmlInfo } from "./html";
import { fieldsOf, infoOf } from "./index";
import { componentOfLayer, type Project } from "./project";
import type {
  Layer,
  Model,
  Property,
  WireLayer,
  WireModel,
  WireProperty,
} from "./model";

/** Kinds that say nothing alone, without the members or the items that a description has. */
const structured = new Set<PropField["kind"] | undefined>([
  "object",
  "list",
  "style",
  "breakpoints",
]);

/** The property of the catalog whose type a property of the app has. */
function likeOf(like: string | undefined): PropField | undefined {
  if (!like) return;
  const [tag, name] = like.split(".");
  const info = infoOf(tag);
  const fields = info ? fieldsOf(info) : htmlInfo(tag)?.props;
  if (!fields || !Object.hasOwn(fields, name)) return;
  // What applies without it and whether it can be missing is up to the component.
  const { default: _, coded: __, required: ___, ...field } = fields[name];
  return field as PropField;
}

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
    const own = project && componentOfLayer(project, layer);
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
          .flatMap((f) => {
            const known = described?.get(f.name);
            const like = likeOf(f.like);
            const spec = like
              ? {
                  ...like,
                  ...(known?.description && { description: known.description }),
                  ...(known?.deprecated && { deprecated: known.deprecated }),
                }
              : known;
            // The engine can know a component of the app a moment earlier than whoever asks here.
            if (spec || !structured.has(f.kind))
              return property(f, spec, f.name, layer);
            const { parts, ...others } = f;
            const locked = f.locked ?? f.source;
            return parts || locked !== undefined
              ? ({ ...others, kind: "text", locked: locked ?? "{…}" } as const)
              : [];
          }),
        ...Object.entries(known ?? {}).map(([name, spec]) =>
          property(present.get(name), spec, name, layer),
        ),
      ],
    };
  });
  const { revision, file, problems, empty, components: declared } = model;
  return {
    revision,
    file,
    layers,
    ...(empty && { empty }),
    ...(problems && { problems }),
    ...(declared && { components: declared }),
  };
}

/**
 * An element as the value of a property is a layer of its own, and no code that nobody can change.
 * Tells each property which layer that is. For all layers of a model.
 */
export function fillSlots(layers: readonly Layer[]): Layer[] {
  const next = [...layers];
  const around: number[] = [];
  layers.forEach((layer, index) => {
    around.length = layer.depth;
    around.push(index);
    const prop = layer.prop ?? layer.scoped?.prop;
    const holder = around.at(-2);
    if (prop === undefined || holder === undefined) return;
    const fields = next[holder].fields.map((field) => {
      if (field.name !== prop) return field;
      const { locked: _, line: __, ...others } = field;
      return { ...others, filled: layer.id } as Property;
    });
    next[holder] = { ...next[holder], fields };
  });
  return next;
}
