import type { Layer } from "../../../../tooling/catalog";

export const lineAt = (source: string, offset: number) =>
  source.slice(0, offset).split("\n").length;

/** The line of an attribute, falling back to the line of its element. */
export function attributeLine(layer: Layer, name: string) {
  const at = new RegExp(`[\\s]${name}(?=[\\s=/>])`).exec(layer.opening);
  return at ? layer.line + lineAt(layer.opening, at.index + 1) - 1 : layer.line;
}
