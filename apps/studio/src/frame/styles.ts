import { themeTokens, type ThemeTokenKind } from "@lesomnus/nox";
import type { Layer, Property } from "../../../../tooling/catalog";
import type { Styles } from "../client/overlay";

type Value = string | number | boolean;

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

const properties: Record<string, string> = {
  gap: "gap",
  rowGap: "row-gap",
  columnGap: "column-gap",
  padding: "padding",
  paddingX: "padding-inline",
  paddingY: "padding-block",
  paddingTop: "padding-top",
  paddingRight: "padding-right",
  paddingBottom: "padding-bottom",
  paddingLeft: "padding-left",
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

const alone = new Set(
  "width height columns rows span rowSpan border x y".split(" "),
);
/** Whether `stylesOf` can show a value, so that nothing has to render for it. */
export const hasStyle = (
  component: string,
  { name }: Pick<Property, "name">,
  value: Value,
) =>
  alone.has(name) ||
  (name === "wrap" && typeof value === "boolean") ||
  (component === "Icon" && name === "size") ||
  (typeof value !== "boolean" &&
    !!(special[component]?.[name] ?? properties[name]));

/** The CSS that shows a property on an element of the screen. */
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

export function stylesOf(
  node: HTMLElement,
  layers: readonly Layer[],
  id: string,
  name: string,
  value: Value,
): Styles {
  const layer = layers.find((l) => l.id === id);
  const field = layer?.fields.find((f) => f.name === name);
  return layer && field ? styles(node, layer.name, field, value) : [];
}
