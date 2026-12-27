import {
  fillSlots,
  type Layer,
  type Model,
  type WireLayer,
  type WireModel,
} from "../../../../tooling/catalog";
import { readModel, usesTheme } from "../state/html";

const equal = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.hasOwn(b, key) &&
        equal(a[key as keyof typeof a], b[key as keyof typeof b]),
    )
  );
};

const LIMIT = 60;
/** `plain` does not say yet which layers are the values of properties. */
type Known = { wire: WireModel; plain: Model; model: Model };
const known = new Map<string, Known>();
let latest: Known | undefined;

/** Makes every model again, because the same source means more now. */
export function forgetModels() {
  known.clear();
  // The next model takes over the layers that are the same in the file.
  latest = undefined;
}

/** A layer with every part that is the same as before taken from there. */
function share(layer: Layer, before: Layer | undefined): Layer {
  if (!before || before.name !== layer.name) return layer;
  const fields = layer.fields.map((field, i) => {
    const old = before.fields[i];
    return equal(field, old) ? old : field;
  });
  const same =
    fields.length === before.fields.length &&
    fields.every((field, i) => field === before.fields[i]);
  const next = { ...layer, fields: same ? before.fields : fields };
  return same && equal(next, before) ? before : next;
}
/** What `readModel` reads of a layer is the same, so its fields are as well. */
const alike = (a: WireLayer, b: WireLayer | undefined) =>
  !!b &&
  a.name === b.name &&
  a.locked === b.locked &&
  a.scope === b.scope &&
  a.local === b.local &&
  a.external === b.external &&
  a.fragment === b.fragment &&
  a.project === b.project &&
  a.html === b.html &&
  a.drawing === b.drawing &&
  equal(a.fields, b.fields);

/**
 * The model of a version. The edit server and the dev server both send it, and it is made once.
 * What an edit did not change are the same objects as in the version before, so that whoever shows
 * a layer or a property can tell that at once.
 */
export function modelOf(wire: WireModel, source: string): Model {
  const key = `${wire.file} ${wire.revision}`;
  const found = known.get(key);
  // A version that cannot be shown yet has no layers. An answer from before the types of the app
  // were known has others.
  if (found && equal(found.wire.layers, wire.layers))
    return (latest = found).model;
  const plain = make(wire, source, latest);
  const layers = fillSlots(plain.layers).map((layer, i) =>
    layer === plain.layers[i] ? layer : share(layer, latest?.model.layers[i]),
  );
  const same = layers.every((layer, i) => layer === latest?.model.layers[i]);
  const model = {
    ...plain,
    layers:
      same && latest && layers.length === latest.model.layers.length
        ? latest.model.layers
        : layers,
  };
  latest = { wire, plain, model };
  known.delete(key);
  known.set(key, latest);
  if (known.size > LIMIT) known.delete(known.keys().next().value!);
  return model;
}
function make(wire: WireModel, source: string, last: Known | undefined): Model {
  const themed = usesTheme(wire.layers);
  if (last?.wire.file !== wire.file || usesTheme(last.wire.layers) !== themed)
    return readModel(wire, source);
  // An element that is added or removed shifts the ones after it.
  const by = wire.layers.length - last.wire.layers.length;
  const places = wire.layers.map((layer, i) =>
    alike(layer, last.wire.layers[i])
      ? i
      : alike(layer, last.wire.layers[i - by])
        ? i - by
        : -1,
  );
  const fresh = readModel(
    { ...wire, layers: wire.layers.filter((_, i) => places[i] < 0) },
    source,
    themed,
  );
  let made = 0;
  const layers = wire.layers.map((layer, i): Layer => {
    const place = places[i];
    if (place < 0) return share(fresh.layers[made++], last.plain.layers[i]);
    const before = last.plain.layers[place];
    const opening = source.slice(layer.start, layer.openingEnd);
    const next = {
      ...layer,
      ...(before.themed && { themed: true }),
      opening,
      fields: before.fields,
    };
    return equal(next, before) ? before : next;
  });
  const same =
    !by && layers.every((layer, i) => layer === last.plain.layers[i]);
  return { ...fresh, layers: same ? last.plain.layers : layers };
}
