import { spacing } from "@lesomnus/nox";
import type { Value } from "../state/store";
import { dom, nodesOf } from "./dom";

export const isToken = (value: unknown): value is keyof typeof spacing =>
  typeof value === "string" && Object.hasOwn(spacing, value);
/** Resolve a spacing token or number to pixels using the current theme. */
export function toPixels(value: Value | undefined) {
  if (!isToken(value)) return Number(value ?? 0) || 0;
  const unit = getComputedStyle(dom.art ?? document.documentElement);
  return (
    spacing[value] * (parseFloat(unit.getPropertyValue("--ui-space")) || 4)
  );
}
/** The token closest to a pixel value, so token spacing stays a token. */
export function nearestToken(px: number) {
  const names = Object.keys(spacing) as (keyof typeof spacing)[];
  return names.reduce((best, name) =>
    Math.abs(toPixels(name) - px) < Math.abs(toPixels(best) - px) ? name : best,
  );
}

const lengths: Record<string, string> = {
  gap: "gap",
  padding: "padding",
  width: "width",
  height: "height",
  radius: "border-radius",
};
const keywords: Record<string, string> = {
  direction: "flex-direction",
  align: "align-items",
  justify: "justify-content",
  fit: "object-fit",
  ratio: "aspect-ratio",
};
function style(
  node: HTMLElement,
  name: string,
  value: Value,
): [string, string] | undefined {
  if (lengths[name]) return [lengths[name], toPixels(value) + "px"];
  if (keywords[name]) return [keywords[name], String(value)];
  if (name === "wrap") return ["flex-wrap", value ? "wrap" : "nowrap"];
  if (name === "columns")
    return ["grid-template-columns", `repeat(${value},minmax(0,1fr))`];
  if (name === "span") return ["grid-column", `span ${value}`];
  if (name === "rowSpan") return ["grid-row", `span ${value}`];
  if (name === "x" || name === "y") {
    // The component decides which edge its offset uses; follow that edge.
    const edges = name === "x" ? ["left", "right"] : ["top", "bottom"];
    const edge = edges.find((e) => node.style.getPropertyValue(e)) ?? edges[0];
    const centered = node.style.getPropertyValue(edge).includes("%");
    return [edge, centered ? `calc(50% + ${value}px)` : value + "px"];
  }
}

// Values are previewed on the elements themselves. Saving remounts the screen;
// anything else restores the inline styles the component rendered.
let restore: (() => void)[] = [];
export function clearPreview() {
  // Later overrides were read on top of earlier ones.
  for (const undo of restore.reverse()) undo();
  restore = [];
}
export function previewProps(id: string, values: Record<string, Value>) {
  clearPreview();
  for (const node of nodesOf(id))
    for (const [name, value] of Object.entries(values)) {
      const next = style(node, name, value);
      if (!next) continue;
      const [prop, css] = next;
      const before = node.style.getPropertyValue(prop);
      node.style.setProperty(prop, css);
      restore.push(() => node.style.setProperty(prop, before));
    }
}
/** Shift an element while it is dragged without changing its layout. */
export function previewOffset(id: string, x: number, y: number) {
  clearPreview();
  for (const node of nodesOf(id)) {
    node.style.translate = `${x}px ${y}px`;
    node.style.opacity = "0.6";
    restore.push(() => {
      node.style.translate = "";
      node.style.opacity = "";
    });
  }
}
