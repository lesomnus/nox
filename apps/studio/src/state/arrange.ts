import type { Layer, NodeCommand } from "../../../../tooling/catalog";
import { childrenOf, indexOf, outermost, parentOf } from "./tree";

type Layers = readonly Layer[];
/** `index` counts the elements and texts of the parent before the edit. The end when omitted. */
export type Place = {
  parent: string;
  index?: number;
  /** A property that takes one element, such as `icon`. */
  slot?: string;
};

/**
 * The places of the texts that stand among elements in a container, if nothing else is there. They
 * are no layers, and `index` counts them all the same.
 */
export function textPlaces(layers: Layers, parent: Layer): number[] {
  const children = childrenOf(layers, parent.id);
  const isText = ({ name, value }: Layer["fields"][number]) =>
    name === "content" && typeof value === "string" && !!value.trim();
  if (!children.length) return parent.fields.some(isText) ? [0] : [];
  const isOrdered = children.some(
    (l) => (l.reorderGroup ?? l.scoped?.reorderGroup) === parent.id,
  );
  if (!isOrdered) return [];
  return parent.fields.flatMap(({ name, value, place }) => {
    const number = /^content\.(\d+)$/.exec(name)?.[1];
    return number !== undefined && value !== undefined
      ? [place ?? Number(number)]
      : [];
  });
}

const byId = (layers: Layers, id: string) => layers[indexOf(layers, id)];
/** The places of these layers in one parent, or undefined if they have different ones. */
function placesIn(layers: Layers, ids: readonly string[]) {
  const parent = ids.length ? parentOf(layers, ids[0])?.id : undefined;
  const places = ids.map((id) => byId(layers, id)?.index);
  if (!parent || ids.some((id) => parentOf(layers, id)?.id !== parent)) return;
  if (places.includes(undefined)) return;
  return { parent, places: places as number[] };
}
/** Whether an edit can treat these layers as one group. */
export const areSiblings = (layers: Layers, ids: readonly string[]) =>
  !!placesIn(layers, outermost(layers, ids));

/** Commands of one batch run in order, so each index counts what the earlier ones did. */
export function moveCommands(
  layers: Layers,
  given: readonly string[],
  { parent, index, slot }: Place,
): NodeCommand[] {
  const ids = outermost(layers, given);
  if (slot !== undefined)
    return ids.length === 1
      ? [{ type: "reparent", id: ids[0], parent, slot }]
      : [];
  const own = placesIn(layers, ids);
  if (own?.parent === parent && index !== undefined) {
    const [first] = own.places;
    const together = own.places.every((place, i) => place === first + i);
    if (together && index >= first && index <= first + ids.length) return [];
  }
  let left = 0;
  return ids.map((id, i) => {
    const at = index === undefined ? undefined : index + i - left;
    const layer = byId(layers, id);
    if (
      index !== undefined &&
      parentOf(layers, id)?.id === parent &&
      layer.index! < index
    )
      left++;
    return { type: "reparent", id, parent, index: at };
  });
}

/** Elements that are words of a text, which a space keeps apart from the others. */
const words = new Set(
  "a abbr b cite code em i kbd mark q s small span strong time u".split(" "),
);
/**
 * Commands that move layers, with the spaces that somebody would type around one that comes from
 * another text. Among the texts that it is in, the engine keeps those that are there.
 */
export function withSpaces(
  layers: Layers,
  commands: NodeCommand[],
): NodeCommand[] {
  const [move, ...others] = commands;
  if (move?.type !== "reparent" || others.length || move.slot) return commands;
  const layer = byId(layers, move.id);
  const parent = byId(layers, move.parent);
  if (!layer?.html || !words.has(layer.name) || !parent) return commands;
  if (parentOf(layers, move.id) === parent) return commands;
  const count = childrenOf(layers, parent.id).length;
  const places = textPlaces(layers, parent);
  const index = move.index ?? count + places.length;
  const textAt = (at: number) => {
    if (!places.includes(at)) return;
    for (const { name, value, place } of parent.fields) {
      const own = count ? /^content\.(\d+)$/.exec(name)?.[1] : undefined;
      const isIt = count
        ? own !== undefined && (place ?? Number(own)) === at
        : name === "content";
      if (!isIt || typeof value !== "string") continue;
      // The layer is one of the parts by then.
      const number = Number(own ?? 0) + (at < index ? 0 : 1);
      return { name: `content.${number}`, value };
    }
  };
  const [before, after] = [textAt(index - 1), textAt(index)];
  const set = (name: string, value: string): NodeCommand => {
    return { type: "set", id: parent.id, name, value };
  };
  return [
    move,
    ...(before && /[^\s([{“‘«/]$/.test(before.value)
      ? [set(before.name, `${before.value} `)]
      : []),
    ...(after && /^[^\s.,;:!?)\]}”’»/…]/.test(after.value)
      ? [set(after.name, ` ${after.value}`)]
      : []),
  ];
}

/**
 * Copies elements to a place. The copy stays where the element was and the element itself moves,
 * so its ID, the selection and a drag follow the copy the designer is looking at.
 */
export function copyCommands(
  layers: Layers,
  given: readonly string[],
  { parent, index }: Place,
): NodeCommand[] {
  return outermost(layers, given).flatMap((id, i): NodeCommand[] => {
    const inside = parentOf(layers, id)?.id === parent;
    const shift =
      inside && index !== undefined && byId(layers, id).index! < index ? 1 : 0;
    return [
      { type: "duplicate", id },
      {
        type: "reparent",
        id,
        parent,
        index: index === undefined ? undefined : index + i + shift,
      },
    ];
  });
}

/** Puts one container around several layers of the same parent, at the place of the first. */
export function wrapCommands(
  layers: Layers,
  given: readonly string[],
  name: string,
  /** The container as JSX, if it should not start like in the palette. */
  source?: string,
): NodeCommand[] | undefined {
  const ids = outermost(layers, given);
  const wrap = { type: "wrap" as const, id: ids[0], name, source };
  if (ids.length === 1) return [wrap];
  const own = placesIn(layers, ids);
  if (!own) return;
  const [first] = own.places;
  const gather = ids.flatMap((id, i): NodeCommand[] =>
    own.places[i] === first + i
      ? []
      : [{ type: "reparent", id, parent: own.parent, index: first + i }],
  );
  return [...gather, { ...wrap, to: ids.at(-1)! }];
}

/**
 * The first and the last of siblings with no other layer between them, or one layer twice. Comments
 * and code can be between them.
 */
export function runOf(layers: Layers, given: readonly string[]) {
  const ids = outermost(layers, given);
  if (ids.length < 2) return ids.length ? [ids[0], ids[0]] : undefined;
  const parent = parentOf(layers, ids[0]);
  if (!parent) return;
  const children = childrenOf(layers, parent.id);
  const places = ids.map((id) => children.findIndex((l) => l.id === id));
  const isPart = (id: string) => byId(layers, id).prop !== undefined;
  return places[0] >= 0 &&
    places.every((place, i) => place === places[0] + i) &&
    !ids.some(isPart)
    ? [ids[0], ids.at(-1)!]
    : undefined;
}

/** Moves an element some places among its siblings and the texts next to them, as far as it goes. */
export function stepCommands(
  layers: Layers,
  { id, index: from }: Layer,
  by: number,
): NodeCommand[] {
  const parent = parentOf(layers, id);
  if (!parent || from === undefined) return [];
  // A space of its own, as in `{" "}`, is no step.
  const stops = [
    ...textPlaces(layers, parent),
    ...childrenOf(layers, parent.id).flatMap((l) => l.index ?? []),
  ].sort((a, b) => a - b);
  const to = stops[stops.indexOf(from) + by] ?? stops.at(by < 0 ? 0 : -1)!;
  const index = to > from ? to + 1 : to;
  return moveCommands(layers, [id], { parent: parent.id, index });
}

/** Moves siblings some places towards the start or the end of their parent, as far as it goes. */
export function shiftCommands(
  layers: Layers,
  given: readonly string[],
  by: number,
) {
  const own = placesIn(layers, outermost(layers, given));
  if (!own) return [];
  const end = Math.max(
    ...childrenOf(layers, own.parent).map((l) => l.index ?? 0),
    ...textPlaces(layers, byId(layers, own.parent)),
  );
  const last = own.places.at(-1)!;
  if (by < 0 ? !own.places[0] : last >= end) return [];
  const index =
    by < 0 ? Math.max(0, own.places[0] + by) : Math.min(end, last + by) + 1;
  return moveCommands(layers, given, { parent: own.parent, index });
}
