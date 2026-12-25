import type { EditCommand } from "./protocol";

export type Styles = [property: string, css: string][];
/** The CSS that shows a property value on an element, as far as it can be shown that way. */
export type StyleOf = (
  node: HTMLElement,
  id: string,
  name: string,
  value: string | number | boolean,
) => Styles;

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
const numbers: StyleOf = (_node, _id, name, value) => {
  if (typeof value !== "number") return [];
  if (name in pixels) return [[pixels[name], value + "px"]];
  return name in tracks ? [tracks[name](value)] : [];
};

const selector = (id: string) => `[data-nox-node="${CSS.escape(id)}"]`;

/**
 * Draws `state.overlay` on the rendered screen: properties as styles, and moves between siblings.
 * Other edits appear with the next version of the screen. Returns a function that restores the
 * screen.
 *
 * Styles go to a stylesheet, since React would not know about a changed `style` attribute. A move
 * does change the elements, so undo it before React renders the screen again.
 */
export function applyOverlay(
  root: ParentNode,
  commands: EditCommand[],
  styleOf: StyleOf = numbers,
  /** A selector in front of every rule, if the page shows the screen more than once. */
  scope = "",
) {
  const restore: (() => void)[] = [];
  const find = (id: string) => root.querySelector<HTMLElement>(selector(id));
  // Layers are numbered in source order, so the number tells which way a node goes.
  const order = (id: string) => Number(id.slice(1));
  const sheet = document.createElement("style");
  sheet.dataset.noxOverlay = "";
  const rule = (id: string, styles: Styles) => {
    if (!styles.length) return;
    const body = styles.map(([name, css]) => `${name}:${css}!important`);
    if (!sheet.isConnected) document.head.append(sheet);
    // A value from a text field cannot end the rule: this parses one rule or none.
    try {
      sheet.sheet!.insertRule(
        `${scope}${selector(id)}{${body.join(";")}}`,
        sheet.sheet!.cssRules.length,
      );
    } catch {
      // Not CSS. The next version of the screen shows what it does.
    }
  };
  const draw = (command: EditCommand) => {
    if (command.type === "batch") return command.commands.forEach(draw);
    const node = find(command.id);
    if (!node) return;
    // The next version of the screen shows what a rule or a track does.
    if (
      command.type === "set" &&
      !command.path &&
      typeof command.value !== "object"
    )
      rule(command.id, styleOf(node, command.id, command.name, command.value));
    if (command.type === "remove") rule(command.id, [["display", "none"]]);
    if (command.type === "move") {
      const to = find(command.to);
      const parent = node.parentNode;
      if (!to || !parent || parent !== to.parentNode || to === node) return;
      const next = node.nextSibling;
      const after = order(command.id) < order(command.to);
      parent.insertBefore(node, after ? to.nextSibling : to);
      restore.push(() => {
        if (node.parentNode !== parent) return;
        if (!next || next.parentNode === parent)
          parent.insertBefore(node, next);
      });
    }
  };
  commands.forEach(draw);
  return () => {
    sheet.remove();
    while (restore.length) restore.pop()!();
  };
}
