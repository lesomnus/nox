import type { Layer, Property } from "../../../../tooling/catalog";

export const sections = [
  "Content",
  "Layout",
  "Size",
  "Spacing",
  "Typography",
  "Appearance",
  "Behavior",
  "Accessibility",
] as const;
export type SectionName = (typeof sections)[number];

const list = (section: SectionName, names: string) =>
  names.split(" ").map((name): [string, SectionName] => [name, section]);
const known = new Map([
  ...list(
    "Content",
    "content name src alt label href placeholder display title",
  ),
  ...list(
    "Layout",
    "direction align justify gap wrap rowGap columnGap columns rows below span rowSpan column row anchor x y vertical side",
  ),
  ...list("Size", "ratio basis alignSelf justifySelf fullWidth fillHeight"),
  ...list("Spacing", "gutter inset"),
  // Read out, and never on the screen.
  ...list("Accessibility", "aria-label scrollbarLabel"),
]);
const text = "variant as font size weight align wrap lines truncate color";
/** Group by meaning so properties added to the catalog find a sensible place. */
export function sectionOf(layer: Layer, { name, kind }: Property): SectionName {
  if (layer.name === "Text" && text.split(" ").includes(name))
    return "Typography";
  if (known.has(name)) return known.get(name)!;
  if (/width|height|size$|overflow|grow|shrink/i.test(name)) return "Size";
  if (/padding|margin/i.test(name)) return "Spacing";
  if (
    kind === "color" ||
    /radius|variant|fit|position|effect|animated|frame/i.test(name)
  )
    return "Appearance";
  if (/label$|text|placeholder/i.test(name)) return "Content";
  return "Behavior";
}

const rare = new Set(
  "minWidth maxWidth minHeight maxHeight grow shrink basis alignSelf justifySelf overflow paddingX paddingY rowGap columnGap rows column row position placeholder as font lines"
    .split(" ")
    .concat("effect", "type", "border"),
);
/** Properties most elements leave alone. They stay hidden until they are set. */
export const isRare = (layer: Layer, field: Property) =>
  field.value === undefined &&
  !field.locked &&
  (sectionOf(layer, field) === "Behavior"
    ? field.name !== "disabled"
    : rare.has(field.name) &&
      !(layer.name !== "Image" && field.name === "placeholder"));

const labels: Record<string, string> = {
  content: "Text",
  src: "URL",
  alt: "Alt text",
  href: "Link",
  "aria-label": "Accessible label",
  name: "Icon",
  as: "Element",
  x: "X",
  y: "Y",
  paddingX: "Horizontal",
  paddingY: "Vertical",
  minWidth: "Min width",
  maxWidth: "Max width",
  minHeight: "Min height",
  maxHeight: "Max height",
  alignSelf: "Align self",
  justifySelf: "Justify self",
};
export const labelOf = (name: string) =>
  labels[name] ??
  name[0].toUpperCase() +
    name.slice(1).replace(/[A-Z]/g, (c) => " " + c.toLowerCase());
