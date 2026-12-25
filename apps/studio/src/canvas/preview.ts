import { themeTokens, type ThemeTokenKind } from "@lesomnus/nox";
import type { Property } from "../../../../tooling/catalog";
import { getState, layerById, type Value } from "../state/store";
import { dom, nodesOf } from "./dom";

export const tokensOf = (kind?: ThemeTokenKind) =>
  kind ? Object.keys(themeTokens[kind]) : [];
export const isToken = (value: unknown, kind?: ThemeTokenKind) =>
  typeof value === "string" &&
  !!kind &&
  Object.hasOwn(themeTokens[kind], value);
/** The CSS a property value stands for. */
export function cssOf(value: Value, kind?: ThemeTokenKind) {
  if (typeof value === "number") return `${value}px`;
  const names: Readonly<Record<string, string>> = kind ? themeTokens[kind] : {};
  return Object.hasOwn(names, String(value))
    ? names[String(value)]
    : String(value);
}

let probe: HTMLElement | undefined;
/** Resolve CSS with the current theme, outside the screen. */
export function resolveCss(property: string, value: string) {
  if (!probe) {
    probe = document.createElement("div");
    probe.hidden = true;
    document.body.append(probe);
  }
  probe.style.cssText = "";
  probe.style.setProperty(property, value);
  const known = probe.style.getPropertyValue(property);
  return known ? getComputedStyle(probe) : undefined;
}
/** Pixels of a number, token or absolute CSS length; undefined for the rest. */
export function measure(value: Value | undefined, kind?: ThemeTokenKind) {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return undefined;
  const css = cssOf(value, kind);
  const width = resolveCss("width", css)?.width ?? "";
  return /^[\d.]+px$/.test(width) ? parseFloat(width) : undefined;
}
export const toPixels = (value: Value | undefined, kind?: ThemeTokenKind) =>
  measure(value, kind) ?? 0;
/** The token closest to a pixel value, so a token stays a token. */
export function nearestToken(px: number, kind: ThemeTokenKind) {
  const distance = (name: string) => Math.abs(toPixels(name, kind) - px);
  return tokensOf(kind).reduce((best, name) =>
    distance(name) < distance(best) ? name : best,
  );
}

const properties: Record<string, string> = {
  gap: "gap",
  rowGap: "row-gap",
  columnGap: "column-gap",
  padding: "padding",
  paddingX: "padding-inline",
  paddingY: "padding-block",
  gutter: "padding-inline",
  radius: "border-radius",
  minWidth: "min-width",
  maxWidth: "max-width",
  minHeight: "min-height",
  maxHeight: "max-height",
  basis: "flex-basis",
  grow: "flex-grow",
  shrink: "flex-shrink",
  alignSelf: "align-self",
  justifySelf: "justify-self",
  overflow: "overflow",
  background: "background",
  color: "color",
  direction: "flex-direction",
  align: "align-items",
  justify: "justify-content",
  fit: "object-fit",
  position: "object-position",
  ratio: "aspect-ratio",
};
const special: Record<string, Record<string, string>> = {
  Text: {
    align: "text-align",
    size: "font-size",
    wrap: "text-wrap",
    font: "font-family",
  },
  Grid: { justify: "justify-items" },
};
type Styles = [property: string, css: string][];

function sizeStyles(node: HTMLElement, axis: string, value: Value): Styles {
  const parent = node.parentElement && getComputedStyle(node.parentElement);
  const flex = !!parent?.display.includes("flex");
  const row = !!parent?.flexDirection.startsWith("row");
  const main = flex && row === (axis === "width");
  if (value === "fill") {
    if (main)
      return [
        [axis, "auto"],
        ["flex", "1 1 0"],
      ];
    if (axis === "height" && (flex || parent?.display.includes("grid")))
      return [
        [axis, "auto"],
        ["align-self", "stretch"],
      ];
    return [[axis, "100%"]];
  }
  const own: Styles = [[axis, value === "hug" ? "fit-content" : cssOf(value)]];
  // A size replaces the share of free space that `fill` asked for.
  if (main) own.push(["flex", value === "hug" ? "0 1 auto" : "0 0 auto"]);
  return own;
}

function styles(
  node: HTMLElement,
  component: string,
  { name, tokens }: Pick<Property, "name" | "tokens">,
  value: Value,
): Styles {
  switch (name) {
    case "width":
    case "height":
      return sizeStyles(node, name, value);
    case "columns":
    case "rows":
      return [[`grid-template-${name}`, `repeat(${value}, minmax(0, 1fr))`]];
    case "span":
      return [["grid-column", `span ${value}`]];
    case "rowSpan":
      return [["grid-row", `span ${value}`]];
    case "border": {
      const css = cssOf(value, tokens);
      return [["border", isToken(value, tokens) ? `1px solid ${css}` : css]];
    }
    case "x":
    case "y": {
      // The component decides which edge its offset uses; follow that edge.
      const inset = getComputedStyle(node).getPropertyValue("--nox-inset");
      const [top, right, , left] = inset.trim().split(/ (?![^(]*\))/);
      const edge =
        name === "x"
          ? left !== "auto" || right === "auto"
            ? "left"
            : "right"
          : top !== "auto"
            ? "top"
            : "bottom";
      const centered = (name === "x" ? left : top)?.includes("%");
      return [[edge, centered ? `calc(50% + ${value}px)` : `${value}px`]];
    }
    case "wrap":
      if (typeof value === "boolean")
        return [["flex-wrap", value ? "wrap" : "nowrap"]];
  }
  if (component === "Icon" && name === "size")
    return [
      ["width", cssOf(value, tokens)],
      ["height", cssOf(value, tokens)],
    ];
  const property = special[component]?.[name] ?? properties[name];
  if (!property || typeof value === "boolean") return [];
  const unitless = name === "grow" || name === "shrink";
  return [[property, unitless ? String(value) : cssOf(value, tokens)]];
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
  const layer = layerById(getState(), id);
  for (const node of nodesOf(id))
    for (const [name, value] of Object.entries(values)) {
      const field = layer?.fields.find((f) => f.name === name);
      if (!layer || !field) continue;
      for (const [property, css] of styles(node, layer.name, field, value)) {
        const before = node.style.getPropertyValue(property);
        node.style.setProperty(property, css);
        restore.push(() => node.style.setProperty(property, before));
      }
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
