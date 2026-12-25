import type {
  BoxProps,
  StackProps,
  TextProps,
  GridProps,
  ButtonProps,
  LayerItemProps,
  ImageProps,
} from "@lesomnus/nox";

type Field =
  | { kind: "text" }
  | { kind: "number" | "space"; min?: number }
  | { kind: "choice"; options: readonly string[] }
  | { kind: "boolean" };
type Fields<T> = Partial<Record<keyof T, Field>>;
const pixels = { kind: "number" } as const;
const gap = { kind: "space" } as const;
const flag = { kind: "boolean" } as const;
const choice = (...options: string[]): Field => ({ kind: "choice", options });
const box = {
  width: pixels,
  height: pixels,
  padding: gap,
  radius: pixels,
} satisfies Fields<BoxProps>;
const stack = {
  direction: choice("row", "column"),
  gap,
  align: choice("start", "center", "end", "stretch", "baseline"),
  justify: choice(
    "start",
    "center",
    "end",
    "space-between",
    "space-around",
    "space-evenly",
  ),
  wrap: flag,
  ...box,
} satisfies Fields<StackProps>;
export const catalog = {
  Layer: box,
  LayerItem: {
    anchor: choice(
      "top-left",
      "top-right",
      "bottom-left",
      "bottom-right",
      "center",
    ),
    x: pixels,
    y: pixels,
    ...box,
  } satisfies Fields<LayerItemProps>,
  AspectRatio: {
    ratio: choice("1 / 1", "4 / 3", "3 / 2", "16 / 9", "9 / 16"),
    ...box,
  },
  Image: {
    src: { kind: "text" },
    alt: { kind: "text" },
    fit: choice("cover", "contain", "fill", "none", "scale-down"),
    width: pixels,
    height: pixels,
  } satisfies Fields<ImageProps>,
  Stack: stack,
  Box: box,
  Text: {
    variant: choice("body", "heading", "muted", "mono"),
    truncate: flag,
  } satisfies Fields<TextProps>,
  Grid: {
    columns: { kind: "number", min: 1 },
    gap,
    ...box,
  } satisfies Fields<GridProps>,
  GridItem: {
    span: { kind: "number", min: 1 },
    rowSpan: { kind: "number", min: 1 },
  },
  Spacer: {},
  Divider: { vertical: flag },
  Button: {
    variant: choice("default", "solid", "outline", "toolbar"),
    disabled: flag,
  } satisfies Fields<ButtonProps>,
  Section: {},
} satisfies Record<string, Record<string, Field>>;
export type ComponentName = keyof typeof catalog;
// Components whose children can be edited.
export const containers: readonly ComponentName[] = [
  "Stack",
  "Box",
  "Section",
  "Grid",
  "GridItem",
  "Layer",
  "LayerItem",
  "AspectRatio",
];
export type Property = Field & {
  name: string;
  value?: string | number | boolean;
  locked?: string;
};
export type Layer = {
  id: string;
  name: ComponentName;
  line: number;
  depth: number;
  reorderGroup?: string;
  container: boolean;
  opening: string;
  fields: Property[];
};
export type Model = { revision: string; layers: Layer[]; file: string };
export type Command = { revision: string } & (
  | { type: "set"; id: string; name: string; value: string | number | boolean }
  | { type: "insert"; id: string; name: string }
  | { type: "move"; id: string; to: string }
  | { type: "undo" | "redo" }
);

// The inspector and source editor share the same list of insertable presets.
export const presets = {
  Text: (tag: string) => `<${tag}>Text</${tag}>`,
  Stack: (tag: string) => `<${tag} gap={8}></${tag}>`,
  Box: (tag: string) => `<${tag} padding={12}></${tag}>`,
  Grid: (tag: string) => `<${tag} columns={2} gap={8}></${tag}>`,
  GridItem: (tag: string) => `<${tag}></${tag}>`,
  Divider: (tag: string) => `<${tag} />`,
  Spacer: (tag: string) => `<${tag} />`,
  Button: (tag: string) => `<${tag} type="button">Button</${tag}>`,
  Layer: (tag: string) => `<${tag} height={120}></${tag}>`,
  LayerItem: (tag: string) =>
    `<${tag} anchor="top-right" padding={8}></${tag}>`,
  AspectRatio: (tag: string) => `<${tag} ratio="16 / 9"></${tag}>`,
  Image: (tag: string) => `<${tag} alt="" width={96} height={96} />`,
} satisfies Partial<Record<ComponentName, (tag: string) => string>>;
export function available(parent: ComponentName) {
  return Object.keys(presets).filter(
    (name) =>
      (name !== "LayerItem" || parent === "Layer") &&
      (name !== "GridItem" || parent === "Grid") &&
      (name !== "Spacer" || parent === "Stack"),
  );
}
