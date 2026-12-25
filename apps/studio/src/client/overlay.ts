import type { EditCommand } from "./protocol";

const pixels: Record<string, string> = {
  gap: "gap",
  padding: "padding",
  width: "width",
  height: "height",
  radius: "border-radius",
};
const tracks: Record<string, (value: number) => [string, string]> = {
  columns: (n) => ["grid-template-columns", `repeat(${n}, minmax(0, 1fr))`],
  span: (n) => ["grid-column", `span ${n}`],
  rowSpan: (n) => ["grid-row", `span ${n}`],
};

/**
 * Draws `state.overlay` on the rendered screen: numbers as inline styles, and moves between
 * siblings. Other edits appear with the next version of the screen. Returns a function that
 * restores the screen. Call it before React renders again, for example as the cleanup of a
 * layout effect.
 */
export function applyOverlay(root: ParentNode, commands: EditCommand[]) {
  const restore: (() => void)[] = [];
  const find = (id: string) =>
    root.querySelector<HTMLElement>(`[data-nox-node="${CSS.escape(id)}"]`);
  // Layers are numbered in source order, so the number tells which way a node goes.
  const order = (id: string) => Number(id.slice(1));
  for (const command of commands) {
    const node = find(command.id);
    if (!node) continue;
    if (command.type === "set" && typeof command.value === "number") {
      const { name, value } = command;
      const [property, text] =
        name in pixels
          ? [pixels[name], value + "px"]
          : (tracks[name]?.(value) ?? []);
      if (!property || text === undefined) continue;
      const before = node.style.getPropertyValue(property);
      node.style.setProperty(property, text);
      restore.push(() => node.style.setProperty(property, before));
    }
    if (command.type === "move") {
      const to = find(command.to);
      const parent = node.parentNode;
      if (!to || !parent || parent !== to.parentNode || to === node) continue;
      const next = node.nextSibling;
      const after = order(command.id) < order(command.to);
      parent.insertBefore(node, after ? to.nextSibling : to);
      restore.push(() => {
        if (node.parentNode !== parent) return;
        if (!next || next.parentNode === parent)
          parent.insertBefore(node, next);
      });
    }
  }
  return () => {
    while (restore.length) restore.pop()!();
  };
}
