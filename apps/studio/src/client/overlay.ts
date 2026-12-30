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

const unitless = new Set([
  "flexGrow",
  "flexShrink",
  "zIndex",
  "opacity",
  "fontWeight",
  "lineHeight",
]);
/** A member of a `style` object as React writes it. */
export const inlineStyle = (
  name: string,
  value: string | number | boolean,
): Styles => [
  [
    name.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()),
    typeof value === "number" && !unitless.has(name)
      ? `${value}px`
      : String(value),
  ],
];

/** The elements of a layer. A component of the app stands for the elements it begins with. */
export const selectorOf = (id: string) =>
  `:is([data-nox-node="${CSS.escape(id)}"],[data-nox-root~="${CSS.escape(id)}"])`;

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
  const find = (id: string) => root.querySelector<HTMLElement>(selectorOf(id));
  const all = (id: string) => [
    ...root.querySelectorAll<HTMLElement>(selectorOf(id)),
  ];
  const sheet = document.createElement("style");
  sheet.dataset.noxOverlay = "";
  const rule = (id: string, styles: Styles) => {
    if (!styles.length) return;
    const body = styles.map(([name, css]) => `${name}:${css}!important`);
    if (!sheet.isConnected) document.head.append(sheet);
    // A value from a text field cannot end the rule: this parses one rule or none.
    try {
      sheet.sheet!.insertRule(
        `${scope}${selectorOf(id)}{${body.join(";")}}`,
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
    if (
      command.type === "set" &&
      command.name === "style" &&
      command.path?.length === 1 &&
      typeof command.value !== "object"
    )
      rule(command.id, inlineStyle(String(command.path[0]), command.value));
    if (command.type === "remove") rule(command.id, [["display", "none"]]);
    if (command.type === "move") {
      // A list or a shared component has the same two elements in several places.
      const targets = all(command.to);
      const from = all(command.id).find((n) =>
        targets.some((to) => to.parentNode === n.parentNode),
      );
      const near = targets.find((to) => to.parentNode === from?.parentNode);
      if (!from || !near) return;
      // 4: `near` follows.
      const after = !!(from.compareDocumentPosition(near) & 4);
      for (const parent of new Set(targets.map((to) => to.parentNode))) {
        const own = all(command.id).filter((n) => n.parentNode === parent);
        const among = targets.filter((to) => to.parentNode === parent);
        const to = after ? among.at(-1) : among[0];
        if (!to || !parent || own.includes(to)) continue;
        const place = after ? to.nextSibling : to;
        for (const node of own) {
          const next = node.nextSibling;
          parent.insertBefore(node, place);
          restore.push(() => {
            if (node.parentNode !== parent) return;
            if (!next || next.parentNode === parent)
              parent.insertBefore(node, next);
          });
        }
      }
    }
  };
  commands.forEach(draw);
  return () => {
    sheet.remove();
    while (restore.length) restore.pop()!();
  };
}
