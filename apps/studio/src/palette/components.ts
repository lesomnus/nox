import { categories, palette } from "../../../../tooling/catalog";

// Names a designer may look for that differ from the component name.
const words: Record<string, string> = {
  Stack: "flex auto layout",
  Box: "container frame",
  Grid: "columns",
  GridItem: "cell span",
  Layer: "absolute overlay positioned overlap",
  LayerItem: "badge absolute positioned",
  Spacer: "fill push",
  Divider: "separator rule line",
  AspectRatio: "video 16:9",
  Text: "label title paragraph heading",
  Image: "photo picture avatar",
  Icon: "symbol glyph",
  Button: "action cta",
  LinkButton: "anchor",
  Switch: "toggle",
  ValueMenu: "select dropdown",
  SegmentedControl: "tabs options",
  DatePicker: "calendar",
  Skeleton: "loading placeholder",
  Dialog: "modal",
  Drawer: "sheet sidebar",
};
/** Everything the catalog can insert. Presets keep their id as their name. */
export const items = [...palette]
  .sort(
    (a, b) => categories.indexOf(a.category) - categories.indexOf(b.category),
  )
  .map((item) => {
    const plain = !item.id.startsWith("nox.preset.");
    return {
      ...item,
      /** What an `insert` command calls it. */
      name: plain ? item.component : item.id,
      words: plain ? (words[item.component] ?? "") : item.component,
    };
  });
export const search = (query: string) => {
  const parts = query.trim().toLowerCase().split(/\s+/);
  const matches = items.filter((item) => {
    const text =
      `${item.label} ${item.component} ${item.category} ${item.words}`.toLowerCase();
    return parts.every((part) => text.includes(part));
  });
  // A name that starts with the text beats one that only mentions it.
  const rank = (label: string) =>
    parts[0] && label.toLowerCase().startsWith(parts[0]) ? 0 : 1;
  return parts[0]
    ? matches.sort((a, b) => rank(a.label) - rank(b.label))
    : matches;
};
