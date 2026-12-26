import type {
  EditCommand,
  Layer,
  LayerScope,
  Model,
} from "../../../../tooling/catalog";

/**
 * What a person agreed to once. The rows of a list and the uses of a component come from one
 * element each, so an edit changes all of them. `list` is for moving and copying a row and "remove" for
 * deleting one, which do that to the list as a whole.
 */
export type Consent = LayerScope | "list" | "remove";
const given = new Set<Consent>();
export const allow = (what: readonly Consent[]) =>
  what.forEach((w) => given.add(w));

/** What an edit of a layer needs as its `scope`, if the layer is on the screen more than once. */
export const scopeOf = (layer: Layer | undefined): LayerScope | undefined =>
  layer?.scope ?? layer?.scoped?.scope;

/** What still has to be agreed to before a layer can be changed or, with `place`, moved. */
export function missingConsent(
  layer: Layer | undefined,
  place = false,
  remove = false,
) {
  const scope = scopeOf(layer);
  const wanted: Consent[] = [
    ...(scope ? [scope] : []),
    ...(place && layer?.scoped?.list
      ? [remove ? ("remove" as const) : ("list" as const)]
      : []),
  ];
  return wanted.filter((w) => !given.has(w));
}

function openLayer(layer: Layer, scopes: ReadonlySet<Consent>): Layer {
  const scope = scopeOf(layer);
  if (!scope || !scopes.has(scope)) return layer;
  const { index, reorderGroup, removable, container } = layer.scoped ?? {};
  return {
    ...layer,
    index,
    reorderGroup,
    removable,
    container: !!container,
    fields: layer.fields.map((f) =>
      f.unlock === scope ? { ...f, locked: undefined } : f,
    ),
  };
}
const openWith = (model: Model, scopes: ReadonlySet<Consent>): Model =>
  model.layers.some((l) => scopes.has(scopeOf(l) as Consent))
    ? { ...model, layers: model.layers.map((l) => openLayer(l, scopes)) }
    : model;

let known = new WeakMap<Model, { agreed: number; open: Model }>();
/** The model with what the consent so far makes possible, as if those layers were there once. */
export function openModel(model: Model): Model {
  if (!given.size) return model;
  const before = known.get(model);
  if (before?.agreed === given.size) return before.open;
  const open = openWith(model, given);
  known.set(model, { agreed: given.size, open });
  return open;
}
const every = new Set<Consent>(["template", "definition"]);
const possible = new WeakMap<Model, Model>();
/** What would be possible with every consent, to offer it. */
export function potentialModel(model: Model): Model {
  let open = possible.get(model);
  if (!open) possible.set(model, (open = openWith(model, every)));
  return open;
}

/** Adds the scope that the edit server asks for before it changes a layer in all its places. */
export function withScope<C extends EditCommand>(
  command: C,
  layers: readonly Layer[],
): C {
  if (command.type === "batch")
    return {
      ...command,
      commands: command.commands.map((c) => withScope(c, layers)),
    };
  if (command.type === "renumber") return command;
  const { id, parent } = command as { id: string; parent?: string };
  const of = (id?: string) => scopeOf(layers.find((l) => l.id === id));
  const scope = of(id) ?? of(parent);
  return scope && given.has(scope) ? { ...command, scope } : command;
}

/** Every use of the component that a layer is one use of, or that it is part of. */
export function usesOf(layers: readonly Layer[], layer: Layer) {
  const line =
    layer.definition?.line ??
    (layer.placement?.by === "component" ? layer.placement.line : undefined);
  return line === undefined
    ? []
    : layers.filter((l) => l.local && l.definition?.line === line);
}
/** Where the component that a layer uses, or is in, begins on the canvas. */
export function definitionOf(layers: readonly Layer[], layer: Layer) {
  const [use] = usesOf(layers, layer);
  const at = use?.definition;
  if (!at) return;
  const root = layers.find((l) => l.start > at.start && l.depth === 0);
  return { line: at.line, name: use.name, root };
}

/** Another screen has other lists and components. Tests also start without what an earlier one agreed to. */
export function forgetConsent() {
  given.clear();
  known = new WeakMap();
}
