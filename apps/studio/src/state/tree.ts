import type { Layer } from "../../../../tooling/catalog";

// Layers are stored in depth-first order, so a subtree is a contiguous run.
export function subtreeEnd(layers: readonly Layer[], index: number) {
  let end = index + 1;
  while (layers[end]?.depth > layers[index].depth) end++;
  return end;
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
  const source = layers.findIndex((l) => l.id === from);
  const target = layers.findIndex((l) => l.id === to);
  const after = source < target;
  const next = layers.slice();
  const subtree = next.splice(source, subtreeEnd(layers, source) - source);
  const slot = after ? subtreeEnd(layers, target) - subtree.length : target;
  next.splice(slot, 0, ...subtree);
  return { base: layers, next, from, to, after };
}
