import { categories, palette } from "../../../../tooling/catalog";

// Names a designer may look for that differ from the component name.
const words: Record<string, string> = {
  Stack: "flex auto layout vstack hstack row column",
  Box: "container frame div view card",
  Grid: "columns table layout",
  GridItem: "cell span",
  Layer: "absolute overlay positioned overlap zstack",
  LayerItem: "badge absolute positioned pin",
  Spacer: "fill push gap",
  Divider: "separator rule line hr",
  AspectRatio: "video 16:9 ratio",
  Container: "center max width wrapper page",
  Text: "label title paragraph heading span typography",
  Image: "photo picture avatar img",
  Icon: "symbol glyph svg",
  Button: "action cta submit",
  LinkButton: "anchor a href navigation",
  Checkbox: "check tick option boolean input",
  Radio: "option choice input",
  Switch: "toggle boolean on off",
  ValueMenu: "select dropdown combobox picker options",
  SegmentedControl: "tabs options toggle group switch",
  DatePicker: "calendar day time input",
  Form: "fields inputs submit",
  FormField: "input text field label textfield textbox",
  Skeleton: "loading placeholder shimmer",
  Progress: "loading bar meter percent",
  Dialog: "modal popup overlay alert window",
  DialogHeader: "modal top",
  DialogTitle: "modal heading",
  DialogDescription: "modal subtitle",
  DialogBody: "modal content",
  DialogFooter: "modal actions buttons",
  Drawer: "sheet sidebar panel overlay",
  Tabs: "navigation tab bar views",
  AppShell: "layout frame sidebar navigation page",
  PageToolbar: "header top bar navbar app bar",
  PageSearch: "input find query filter",
  ListPage: "layout index records",
  DetailPage: "layout record profile",
  Section: "card panel group region",
  SectionLayout: "two columns settings",
  SectionGroup: "cards list",
  SectionHeading: "title header",
  SectionScrollArea: "overflow scroll",
  Table: "grid data rows list",
  TableRow: "tr",
  TableHead: "th column header",
  TableCell: "td",
  TableHeader: "thead",
  TableBody: "tbody",
  TableFooter: "tfoot summary",
  ResourceTable: "data grid list records sort",
  ResourceLink: "anchor record",
  ScrollArea: "overflow scroll scrollbar",
  SplitLayout: "panes resize split view",
  "nox.preset.row": "horizontal hstack inline",
  "nox.preset.column": "vertical vstack",
  "nox.preset.wrap": "flow tags chips",
  "nox.preset.center": "middle",
  "nox.preset.sized-box": "SizedBox square width height",
  "nox.preset.expanded": "Expanded grow flex stretch",
  "nox.preset.flexible": "Flexible hug grow flex",
  "nox.preset.title": "h1 heading page headline",
  "nox.preset.heading": "h2 title section headline subtitle",
  "nox.preset.split": "sidebar two columns responsive",
  "nox.preset.text-field": "input textbox textfield textinput entry email",
  "nox.preset.text-area": "textarea multiline input notes message comment",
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
      words: `${plain ? "" : item.component} ${words[plain ? item.component : item.id] ?? ""}`,
    };
  });
/** What the query names, best first: by the start of a name, by another word for it, by a mention. */
export const search = (query: string) => {
  const parts = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!parts.length) return items;
  const all = parts.join(" ");
  return items
    .flatMap((item) => {
      const label = item.label.toLowerCase();
      const names = `${label} ${item.component} ${item.words}`.toLowerCase();
      // "TextField" and "text field" are the same to whoever types them.
      const text = `${names} ${item.category} ${label.replaceAll(" ", "")}`;
      if (!parts.every((part) => text.toLowerCase().includes(part))) return [];
      const rank = label.startsWith(all)
        ? 0
        : names.split(/\s+/).includes(all)
          ? 1
          : 2;
      return [{ item, rank }];
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ item }) => item);
};
