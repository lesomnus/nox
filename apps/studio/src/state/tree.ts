import type { Layer } from "../../../../tooling/catalog";

type Layers = readonly Layer[];

// Layers are stored in depth-first order, so a subtree is a contiguous run.
export function subtreeEnd(layers: Layers, index: number) {
  let end = index + 1;
  while (layers[end]?.depth > layers[index].depth) end++;
  return end;
}
export const indexOf = (layers: Layers, id: string) =>
  layers.findIndex((l) => l.id === id);

export function parentOf(layers: Layers, id: string) {
  const index = indexOf(layers, id);
  for (let i = index - 1; i >= 0; i--)
    if (layers[i].depth < layers[index].depth) return layers[i];
}
export function childrenOf(layers: Layers, id: string) {
  const index = indexOf(layers, id);
  if (index < 0) return [];
  return layers
    .slice(index + 1, subtreeEnd(layers, index))
    .filter((l) => l.depth === layers[index].depth + 1);
}
export function siblingsOf(layers: Layers, id: string) {
  const parent = parentOf(layers, id);
  return parent
    ? childrenOf(layers, parent.id)
    : layers.filter((l) => l.depth === 0);
}
/** The layer and its ancestors, outermost first. */
export function pathTo(layers: Layers, id: string) {
  const path: Layer[] = [];
  let layer = layers.find((l) => l.id === id);
  while (layer) {
    path.unshift(layer);
    layer = parentOf(layers, layer.id);
  }
  return path;
}

export type StagedMove = {
  base: Layer[];
  next: Layer[];
  from: string;
  to: string;
  after: boolean;
};

/** Apply a sibling move to the layer list before the file has changed. */
export function stageMove(
  layers: Layer[],
  from: string,
  to: string,
): StagedMove {
  const source = indexOf(layers, from);
  const target = indexOf(layers, to);
  const after = source < target;
  const next = layers.slice();
  const subtree = next.splice(source, subtreeEnd(layers, source) - source);
  const slot = after ? subtreeEnd(layers, target) - subtree.length : target;
  next.splice(slot, 0, ...subtree);
  return { base: layers, next, from, to, after };
}

const same = (a: Layer, b: Layer) =>
  a.name === b.name && a.depth === b.depth && a.opening === b.opening;

/**
 * IDs follow source positions, so they shift when somebody adds or removes an
 * element. Follow a layer through the unchanged head and tail of the file.
 */
export function followLayer(before: Layers, after: Layers, id: string) {
  const index = indexOf(before, id);
  if (index < 0) return "";
  const limit = Math.min(before.length, after.length);
  let head = 0;
  while (head < limit && same(before[head], after[head])) head++;
  let tail = 0;
  while (
    tail < limit - head &&
    same(before[before.length - 1 - tail], after[after.length - 1 - tail])
  )
    tail++;
  if (index < head) return after[index].id;
  if (index >= before.length - tail)
    return after[index + after.length - before.length].id;
  // The layer itself changed. Its replacement is at the same offset.
  const next = before.length === after.length ? after[index] : undefined;
  return next?.name === before[index].name ? next.id : "";
}

/** The layer an insertion, copy or wrap added. */
export function newLayer(
  before: Layers,
  after: Layers,
  nodes?: readonly { to: string | null }[],
) {
  if (nodes) {
    const known = new Set(nodes.map((n) => n.to));
    return after.find((l) => !known.has(l.id))?.id ?? "";
  }
  let head = 0;
  while (head < before.length && same(before[head], after[head])) head++;
  return after[head]?.id ?? "";
}
/** Every outermost layer an edit added, such as the elements of one paste. */
export function newLayers(
  before: Layers,
  after: Layers,
  nodes: readonly { to: string | null }[],
) {
  const known = new Set(nodes.map((n) => n.to));
  const added = after.filter((l) => !known.has(l.id)).map((l) => l.id);
  return outermost(after, added.length ? added : [newLayer(before, after)]);
}

/** The given layers in document order, without those inside another one. */
export function outermost(layers: Layers, ids: readonly string[]) {
  const found: string[] = [];
  for (let i = 0; i < layers.length; )
    if (ids.includes(layers[i].id)) {
      found.push(layers[i].id);
      i = subtreeEnd(layers, i);
    } else i++;
  return found;
}
