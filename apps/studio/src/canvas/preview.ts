import { themeTokens, type ThemeTokenKind } from "@lesomnus/nox";
import type { Property } from "../../../../tooling/catalog";
import {
  applyOverlay,
  type NodeCommand,
  type StyleOf,
  type Styles,
} from "../client";
import {
  current,
  getState,
  layerById,
  type Rect,
  type Value,
} from "../state/store";
import { dom, nodeOf, rectOf, touchGeometry } from "./dom";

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

const styleOf: StyleOf = (node, id, name, value) => {
  const layer = layerById(getState(), id);
  const field = layer?.fields.find((f) => f.name === name);
  return layer && field ? styles(node, layer.name, field, value) : [];
};

// What is typed or pointed at is only drawn here. A drag is drawn from `edit.overlay`, until the
// app itself renders the draft.
let local: NodeCommand[] = [];
/** The element that follows the pointer, and where its top-left corner belongs. */
let carried: { id: string; revision: string; x: number; y: number } | undefined;
let slot: Rect | undefined;
let restore = () => {};

/** Draw everything the running screen does not show yet. */
export function draw() {
  restore();
  slot = undefined;
  if (!dom.art) return;
  const { overlay } = getState().edit;
  const undo = applyOverlay(dom.art, [...overlay, ...local], styleOf);
  const lift = document.createElement("style");
  restore = () => {
    restore = () => {};
    lift.remove();
    undo();
  };
  const id = carried && current(carried.id, carried.revision);
  const node = id && nodeOf(id, getState().instance);
  if (carried && node) {
    slot = rectOf(node);
    const { x, y } = carried;
    lift.textContent = `[data-nox-node="${CSS.escape(id)}"]{translate:${x - slot.x}px ${y - slot.y}px!important;opacity:.6!important}`;
    document.head.append(lift);
  }
  touchGeometry();
}
/** Leave the elements as React knows them, before it renders the next version. */
export const undraw = () => restore();
/** Where the carried element will be when it is let go. */
export const carriedSlot = () => slot;

export function clearPreview() {
  if (!local.length) return;
  local = [];
  draw();
}
/** Put down the element of `carry`. */
export function putDown() {
  if (!carried) return;
  carried = undefined;
  draw();
}
export function previewProps(id: string, values: Record<string, Value>) {
  local = Object.entries(values).map(([name, value]) => ({
    type: "set",
    id,
    name,
    value,
  }));
  draw();
}
/** Let an element follow the pointer while its siblings make room. */
export function carry(id: string, revision: string, x: number, y: number) {
  carried = { id, revision, x, y };
  draw();
}
