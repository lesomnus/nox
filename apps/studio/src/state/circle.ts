import {
  moduleOfFile,
  type Layer,
  type Model,
} from "../../../../tooling/catalog";
import { appProject, ownItem, ownOf } from "./app";
import { componentNamed, screenOf, usesIn, type Focus } from "./component";
import { indexOf, subtreeEnd } from "./tree";

type Graph = Readonly<Record<string, readonly string[]>>;

/** What components are called in `renders` of the app: `/src/card#Card`. */
const keyOf = (file: string, name: string) => `${moduleOfFile(file)}#${name}`;
const nameIn = (key: string) => key.slice(key.lastIndexOf("#") + 1);

/** The shortest way from one component to another through what they render. */
export function wayTo(graph: Graph, from: string, to: string) {
  const seen = new Set([from]);
  const ways = [[from]];
  for (const way of ways) {
    const last = way.at(-1)!;
    if (last === to) return way;
    for (const next of graph[last] ?? [])
      if (!seen.has(next)) {
        seen.add(next);
        ways.push([...way, next]);
      }
  }
}
/** `way` leads from what is put somewhere to where that is. `circle.rs` says the same. */
export function reasonOf(way: readonly string[]) {
  const names = way.map(nameIn);
  const [first] = names;
  if (names.length < 2) return `${first} cannot be inside itself.`;
  const steps = names.slice(1).map((name, i) => `${names[i]} contains ${name}`);
  return `${first} cannot be inside ${names.at(-1)}: ${steps.join(", and ")}.`;
}

let open = (): { model: Model } & Focus => ({
  model: { revision: "", file: "", layers: [] },
});
/** Studio tells what is open. A frame has nothing to put anywhere. */
export const tellOpen = (now: typeof open) => void (open = now);

function circleOf(key: string | undefined) {
  if (key === undefined) return;
  const { model, component, shows } = open();
  const home = componentNamed(model, component) ?? screenOf(model, shows);
  if (!home) return;
  const way = wayTo(
    appProject().renders ?? {},
    key,
    keyOf(model.file, home.name),
  );
  return way && reasonOf(way);
}
/**
 * Why a component of the palette cannot be put into what is open, if that would then render itself
 * without end. The edit server has the last word, since it also knows what changed just now.
 */
export const circleWith = (name: string) => circleOf(ownItem(name)?.declared);

/**
 * The components of the open file that the palette does not have, with the reason why they cannot
 * be inserted. Somebody who looks for one by name should learn it.
 */
export function restOfFile(): { name: string; problem: string }[] {
  const { model } = open();
  const known = new Set(
    appProject().components.flatMap((c) => (c.hidden ? [] : [c.declared])),
  );
  return (model.components ?? []).flatMap((c) => {
    const key = keyOf(model.file, c.name);
    if (!c.top || known.has(key)) return [];
    const circle = circleOf(key);
    if (circle) return { name: c.name, problem: circle };
    if (c.exports?.length) return [];
    const problem = usesIn(model.layers, c)
      ? "It is not exported. Copy one of its uses and paste it here."
      : "It is not exported. Do that in the source to insert it.";
    return { name: c.name, problem };
  });
}

/** The components that a layer of what is open uses, with all that it holds. */
export function usedIn(layers: readonly Layer[], id: string) {
  const index = indexOf(layers, id);
  if (index < 0) return [];
  const { model } = open();
  return layers.slice(index, subtreeEnd(layers, index)).flatMap((layer) => {
    // One of the file is known also without the types of the app.
    const local =
      layer.local &&
      model.components?.find((c) => c.start === layer.definition?.start);
    return (
      (local ? keyOf(model.file, local.name) : ownOf(layer)?.declared) ?? []
    );
  });
}
/** The components of the open file that TSX from elsewhere names. */
export const namedIn = (source: string) => {
  const { model } = open();
  return [...source.matchAll(/<([A-Z]\w*)/g)]
    .filter(([, name]) => componentNamed(model, name))
    .map(([, name]) => keyOf(model.file, name));
};
/** The same as `circleWith` for components that something holds. */
export const circleAmong = (used: readonly string[]) =>
  used.map(circleOf).find((reason) => reason);
