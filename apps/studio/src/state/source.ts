import type { Layer } from "../../../../tooling/catalog";

export type SourceRange = { start: number; openingEnd: number; end: number };

/** Map layers to offsets in the file text using their line and opening tag. */
export function locateLayers(source: string, layers: readonly Layer[]) {
  const lines = [0];
  for (let i = 0; i < source.length; i++)
    if (source[i] === "\n") lines.push(i + 1);
  const ranges = new Map<string, SourceRange>();
  const found: { id: string; tag: string; start: number; end: number }[] = [];
  let cursor = 0;
  for (const layer of layers) {
    const from = Math.max(cursor, lines[layer.line - 1] ?? source.length);
    const start = source.indexOf(layer.opening, from);
    // The text and model arrive as separate modules and can differ briefly.
    if (start < 0) return new Map<string, SourceRange>();
    cursor = start + 1;
    const tag = /^<\s*([\w.$]+)/.exec(layer.opening)?.[1] ?? "";
    found.push({ id: layer.id, tag, start, end: start + layer.opening.length });
  }
  found.forEach(({ id, tag, start, end }, index) => {
    const range = { start, openingEnd: end, end };
    ranges.set(id, range);
    if (source.slice(start, end).endsWith("/>")) return;
    const closing = new RegExp(
      `</\\s*${tag.replace(/[.$]/g, "\\$&")}\\s*>`,
      "g",
    );
    closing.lastIndex = end;
    // Skip one closing tag for every nested element with the same name.
    const nested = found
      .slice(index + 1)
      .filter(
        (o) => o.tag === tag && !source.slice(o.start, o.end).endsWith("/>"),
      );
    let match = closing.exec(source);
    let open = 0;
    let seen = 0;
    while (match) {
      while (seen < nested.length && nested[seen].start < match.index) {
        open++;
        seen++;
      }
      if (!open) break;
      open--;
      match = closing.exec(source);
    }
    if (match) range.end = match.index + match[0].length;
  });
  return ranges;
}

export const lineAt = (source: string, offset: number) =>
  source.slice(0, offset).split("\n").length;

/** The line of an attribute, falling back to the line of its element. */
export function attributeLine(layer: Layer, name: string) {
  const at = new RegExp(`[\\s]${name}(?=[\\s=/>])`).exec(layer.opening);
  return at ? layer.line + lineAt(layer.opening, at.index + 1) - 1 : layer.line;
}
