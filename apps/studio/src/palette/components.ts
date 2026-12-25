import { presets } from "../../../../tooling/catalog";

// Names a designer may look for that differ from the component name.
const details: Record<string, { hint: string; words?: string }> = {
  Stack: {
    hint: "Row or column with a gap",
    words: "row column flex auto layout",
  },
  Box: {
    hint: "Padding, size and radius",
    words: "container padding frame center",
  },
  Grid: { hint: "Equal columns", words: "columns table" },
  GridItem: { hint: "Span cells of a Grid", words: "cell span" },
  Layer: { hint: "Overlap elements", words: "absolute overlay positioned" },
  LayerItem: {
    hint: "Anchor inside a Layer",
    words: "badge absolute positioned",
  },
  Spacer: { hint: "Push siblings apart in a Stack", words: "fill expanded" },
  Divider: { hint: "Line between content", words: "separator rule" },
  AspectRatio: { hint: "Keep a width to height ratio", words: "video 16:9" },
  Text: { hint: "Paragraph, heading or label", words: "label title paragraph" },
  Image: { hint: "Picture from a URL", words: "photo picture avatar" },
  Button: { hint: "Clickable action", words: "action cta" },
};
const groups: Record<string, string[]> = {
  Layout: [
    "Stack",
    "Grid",
    "GridItem",
    "Box",
    "Layer",
    "LayerItem",
    "Spacer",
    "Divider",
  ],
  Text: ["Text"],
  Media: ["Image", "AspectRatio"],
};
const groupOf = (name: string) =>
  Object.keys(groups).find((group) => groups[group].includes(name)) ??
  "Controls";

export type PaletteItem = { name: string; group: string; hint: string };
/** Everything the catalog can insert; new presets land under Controls. */
export const items = Object.keys(presets)
  .map((name): PaletteItem & { words: string } => ({
    name,
    group: groupOf(name),
    hint: details[name]?.hint ?? "",
    words: details[name]?.words ?? "",
  }))
  .sort((a, b) => {
    const order = [...Object.keys(groups), "Controls"];
    const place = (item: PaletteItem) =>
      order.indexOf(item.group) * 100 +
      (groups[item.group]?.indexOf(item.name) ?? 0);
    return place(a) - place(b);
  });
export const search = (query: string) => {
  const words = query.trim().toLowerCase().split(/\s+/);
  return items.filter((item) => {
    const text = `${item.name} ${item.group} ${item.words}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
};
