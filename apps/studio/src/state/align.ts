import type {
  Layer,
  Property,
  Value as AnyValue,
} from "../../../../tooling/catalog";
import { isNox } from "../inspector/sections";
import { planBlock, planOutermost } from "./align-block";
import { nameOfLayer } from "./store";
import { childrenOf, parentOf } from "./tree";

/*
 * Aligns layers as in Figma, with what the container around them can say. A layout decides where its
 * children are, so nothing here is a position: it is the `align` and the `justify` of the container, or
 * the `alignSelf` and the `justifySelf` of a child.
 */

export type Axis = "x" | "y";
export type Side = "start" | "center" | "end";
export type Alignment = { axis: Axis; to: Side | "between" };
/** What the canvas shows of the container, which also knows what a style sheet says. */
export type Shown = {
  display: string;
  direction: string;
  /** How much larger it is than what is in it, along the direction, in pixels. */
  room?: number;
  /** It has text of its own, which is no layer. */
  text?: boolean;
  textAlign?: string;
  /** What is in it, by layer. */
  children?: Readonly<Record<string, ShownChild>>;
};
/** What the canvas shows of a layer in a container. */
export type ShownChild = {
  display: string;
  /** It is out of the flow, where `left` and `top` say where it is. */
  placed?: boolean;
  /** There is no room beside it, and nothing of its own says how wide it is. */
  fills?: boolean;
  /** What is in it are words, which `textAlign` is about. */
  words?: boolean;
  textAlign?: string;
  /** How far it is from the left edge of the container, in pixels. */
  from?: number;
};
export type Values = Record<string, AnyValue | undefined>;
export type Plan = {
  /** What to write, by layer. */
  set: [id: string, values: Values][];
  /** What else somebody should know. */
  note?: string;
};
/** Why nothing can be aligned that way, and what does it instead. */
export type Refused = { reason: string };

/** How a container lays out what is in it. */
type Layout = {
  kind: "line" | "grid";
  /** The direction of a line. */
  main: Axis;
  reverse: boolean;
  /** What says where all of the children are on each axis, if anything does. */
  along: string;
  across: string;
};
export const fieldOf = (layer: Layer, name: string): Property | undefined =>
  layer.fields.find((f) => f.name === name);
const textOf = (layer: Layer, name: string) => {
  const value = fieldOf(layer, name)?.value;
  return typeof value === "string" ? value : undefined;
};

function layoutOf(parent: Layer, shown: Shown | undefined): Layout | undefined {
  const line = (direction: string, along: string, across: string): Layout => ({
    ...{ kind: "line", along, across },
    main: direction.startsWith("row") ? "x" : "y",
    reverse: direction.endsWith("reverse"),
  });
  const grid = (along: string, across: string): Layout => ({
    ...{ kind: "grid", main: "x", reverse: false, along, across },
  });
  if (isNox(parent)) {
    if (parent.name === "Stack")
      return line(
        shown?.direction ?? textOf(parent, "direction") ?? "column",
        "justify",
        "align",
      );
    return parent.name === "Grid" ? grid("justify", "align") : undefined;
  }
  if (!parent.html) return;
  const display = shown?.display ?? textOf(parent, "display") ?? "";
  if (display.includes("flex"))
    return line(
      shown?.direction ?? textOf(parent, "flexDirection") ?? "row",
      "justifyContent",
      "alignItems",
    );
  return display.includes("grid")
    ? grid("justifyItems", "alignItems")
    : undefined;
}

const sides = {
  x: ["left", "center", "right"],
  y: ["top", "middle", "bottom"],
};
/** What the property is called in the inspector. */
const labelOf = (given: string) => {
  const name = given.replace(/^style\//, "");
  return (
    name[0].toUpperCase() +
    name.slice(1).replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`)
  );
};

/** Whether a value can be written, or why not. */
export function lacks(layer: Layer, name: string, value: string) {
  const field = fieldOf(layer, name);
  const options = field && "options" in field ? field.options : undefined;
  if (!field || (options && !options.includes(value)))
    return `${nameOfLayer(layer)} has no ${labelOf(name).toLowerCase()}`;
  if (field.locked !== undefined)
    return `code decides ${labelOf(name).toLowerCase()} of ${nameOfLayer(layer)} in line ${field.line ?? layer.line}`;
}
/** A tag such as `p` keeps its spelling. */
export const sentence = (text: string) => `${text.replace(/^code /, "Code ")}.`;

/** What aligns some layers, or why their container cannot. */
export function planAlign(
  layers: readonly Layer[],
  ids: readonly string[],
  { axis, to }: Alignment,
  shownOf: (parent: Layer) => Shown | undefined = () => undefined,
  /** The canvas leaves these out, so nobody can mean them with "all". */
  isHidden: (id: string) => boolean = () => false,
): Plan | Refused {
  const refuse = (reason: string): Refused => ({ reason });
  const chosen = ids.flatMap((id) => layers.find((l) => l.id === id) ?? []);
  const parents = new Set(chosen.map((l) => parentOf(layers, l.id)?.id));
  const parent = chosen[0] && parentOf(layers, chosen[0].id);
  if (!parent) return planOutermost(chosen, { axis, to });
  if (parents.size > 1)
    return refuse("Select layers of one container to align them.");
  const name = nameOfLayer(parent);
  const inSlot = chosen.find((l) => l.prop !== undefined);
  if (inSlot)
    return refuse(
      `${name} decides where its ${inSlot.prop} is, so it cannot be aligned.`,
    );
  if (parent.name === "Layer" && isNox(parent))
    return refuse(
      "A Layer places what is in it freely. Use Anchor, X and Y of the LayerItem.",
    );
  const shown = shownOf(parent);
  const layout = layoutOf(parent, shown);
  if (!layout && parent.html)
    return planBlock(layers, parent, chosen, { axis, to }, shown, isHidden);
  if (!layout)
    return refuse(
      isNox(parent) && parent.container
        ? `${name} does not lay out what is in it in a row or a column. Wrap it in a Stack with Shift+A to align it.`
        : `${name} arranges what is in it by itself.`,
    );
  const { kind, main, reverse } = layout;
  const children = childrenOf(layers, parent.id).filter(
    (l) => l.prop === undefined && !isHidden(l.id),
  );
  const all = children.every((l) => ids.includes(l.id));
  const line = `${name} lays these out in a ${main === "x" ? "row" : "column"}`;
  const isMain = kind === "line" && axis === main;
  const own =
    isMain || (kind === "grid" && axis === "x") ? layout.along : layout.across;

  if (to === "between") {
    if (kind === "grid")
      return refuse(
        `${name} is a grid, and its columns decide the distances. Use Column gap and Row gap.`,
      );
    if (!isMain)
      return refuse(
        `${line}, so there is nothing to distribute ${axis === "x" ? "sideways" : "up and down"}.`,
      );
    if (children.length < 2)
      return refuse("Distributing needs two or more layers.");
    if (!all)
      return refuse(
        `${line} and gives all of them the same distance. Select all ${children.length} to distribute them.`,
      );
    const lack = lacks(parent, own, "space-between");
    if (lack) return refuse(sentence(lack));
    return {
      set: [[parent.id, { [own]: "space-between" }]],
      note: tight(name, main, shown),
    };
  }

  const side: Side =
    isMain && reverse && to !== "center"
      ? to === "start"
        ? "end"
        : "start"
      : to;
  if (all) {
    const lack = lacks(parent, own, side);
    if (lack) return refuse(sentence(lack));
    // What one of them says for itself would win over that.
    const self = selfOf(kind, main, axis);
    const cleared = self
      ? chosen.flatMap((l): Plan["set"] => {
          const field = fieldOf(l, self);
          return field?.value !== undefined && field.locked === undefined
            ? [[l.id, { [self]: undefined }]]
            : [];
        })
      : [];
    return {
      set: [[parent.id, { [own]: side }], ...cleared],
      note: isMain ? tight(name, main, shown) : undefined,
    };
  }
  const self = selfOf(kind, main, axis);
  if (!self)
    return refuse(
      `${line}; use ${labelOf(own)} of ${name}, or select all ${children.length} of them.`,
    );
  const lacking = chosen.map((l) => lacks(l, self, side));
  if (lacking.every((l) => l !== undefined))
    return refuse(
      `${sentence(lacking[0]!)} Select all ${children.length} layers in ${name} to align them together.`,
    );
  return {
    set: chosen.flatMap((l, i): Plan["set"] =>
      lacking[i] === undefined ? [[l.id, { [self]: side }]] : [],
    ),
    note: lacking.some((l) => l !== undefined)
      ? sentence(
          [...new Set(lacking.filter((l) => l !== undefined))].join("; "),
        )
      : undefined,
  };
}
/** What a child says for itself. Along a line only the container can say it. */
const selfOf = (kind: Layout["kind"], main: Axis, axis: Axis) =>
  kind === "grid"
    ? axis === "x"
      ? "justifySelf"
      : "alignSelf"
    : axis === main
      ? undefined
      : "alignSelf";
/** Somebody who sees nothing move should know that the value is there. */
const tight = (name: string, main: Axis, shown: Shown | undefined) =>
  shown?.room !== undefined && shown.room < 1
    ? `${name} is only as ${main === "x" ? "wide" : "high"} as what is in it, so nothing moves until it is larger.`
    : undefined;

/** What it is called in menus and in the history. */
export const nameOfAlign = ({ axis, to }: Alignment) =>
  to === "between"
    ? `Distribute ${axis === "x" ? "horizontally" : "vertically"}`
    : to === "center"
      ? `Align ${axis === "x" ? "horizontal" : "vertical"} centers`
      : `Align ${sides[axis][to === "start" ? 0 : 2]}`;

/** Where the hand is for them, as in Figma for Windows. */
export const alignments: readonly (Alignment & { keys: string[] })[] = [
  { axis: "x", to: "start", keys: ["Alt", "A"] },
  { axis: "x", to: "center", keys: ["Alt", "H"] },
  { axis: "x", to: "end", keys: ["Alt", "D"] },
  { axis: "y", to: "start", keys: ["Alt", "W"] },
  { axis: "y", to: "center", keys: ["Alt", "V"] },
  { axis: "y", to: "end", keys: ["Alt", "S"] },
  { axis: "x", to: "between", keys: ["Alt", "Shift", "H"] },
  { axis: "y", to: "between", keys: ["Alt", "Shift", "V"] },
];
