import type { Layer, Property } from "../../../../tooling/catalog";

/** Literal text next to code or elements is `content.0`, `content.2` and so on. */
export const isRun = (name: string) => /^content\.\d+$/.test(name);
export const isContent = (name: string) => name === "content" || isRun(name);
export const runsOf = (layer: Layer): Property[] =>
  layer.fields.filter((f) => isRun(f.name));

/** The spaces around a run separate it from its neighbors, so typing a new text keeps them. */
export function keepEdges(before: string, typed: string) {
  const [start] = /^\s*/.exec(before)!;
  const [end] = /\s*$/.exec(before.slice(start.length))!;
  return start + typed.trim() + end;
}
