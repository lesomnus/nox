import type { Property } from "../../../../tooling/catalog";

export const sections = [
  "Content",
  "Layout",
  "Size",
  "Spacing",
  "Appearance",
  "Other",
] as const;
export type SectionName = (typeof sections)[number];

const known: Record<string, SectionName> = {
  content: "Content",
  src: "Content",
  alt: "Content",
  direction: "Layout",
  align: "Layout",
  justify: "Layout",
  gap: "Layout",
  wrap: "Layout",
  columns: "Layout",
  below: "Layout",
  span: "Layout",
  rowSpan: "Layout",
  anchor: "Layout",
  x: "Layout",
  y: "Layout",
  vertical: "Layout",
  ratio: "Size",
};
/** Group by meaning so properties added to the catalog find a sensible place. */
export function sectionOf({ name }: Property): SectionName {
  if (known[name]) return known[name];
  if (/width|height|size|overflow|grow|shrink|basis/i.test(name)) return "Size";
  if (/padding|margin|gap/i.test(name)) return "Spacing";
  if (
    /background|border|color|radius|variant|fit|disabled|truncate|shadow|opacity/i.test(
      name,
    )
  )
    return "Appearance";
  return "Other";
}

const labels: Record<string, string> = {
  rowSpan: "Row span",
  content: "Text",
  src: "URL",
  alt: "Alt text",
  x: "X",
  y: "Y",
};
export const labelOf = (name: string) =>
  labels[name] ??
  name[0].toUpperCase() +
    name.slice(1).replace(/[A-Z]/g, (c) => " " + c.toLowerCase());

// What the components use when a property is omitted.
const defaults: Record<string, string> = {
  align: "stretch",
  direction: "column",
  justify: "start",
  variant: "default",
  anchor: "top-left",
  fit: "cover",
};
export const fallbackOf = (field: Property) =>
  field.kind === "choice" &&
  field.name === "variant" &&
  field.options.includes("body")
    ? "body"
    : (defaults[field.name] ?? "");
