import {
  categories,
  insertable,
  palette,
  type Layer,
} from "../../../../tooling/catalog";
import { appInfo, appProject } from "../state/app";
import { fits, isInline } from "../state/nesting";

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
const tagWords: Record<string, string> = {
  div: "box container block",
  section: "region group",
  article: "post card",
  aside: "sidebar",
  header: "top banner",
  footer: "bottom",
  main: "page content",
  nav: "navigation menu",
  p: "paragraph text",
  span: "inline text",
  a: "link anchor href",
  ul: "bullet list unordered",
  ol: "numbered list ordered",
  li: "list item",
  img: "image picture photo",
  input: "text field",
  br: "line break new line",
  hr: "divider rule separator line",
  tr: "table row",
  th: "table header cell column",
  td: "table cell",
  thead: "table header",
  tbody: "table body rows",
  tfoot: "table footer",
  caption: "table title",
};
export type Item = {
  /** What an `insert` command calls it. */
  name: string;
  label: string;
  component: string;
  category: string;
  description?: string;
  words: string;
  /** Why it cannot be inserted anywhere. */
  problem?: string;
};
const catalogItems = () =>
  [...palette]
    .sort(
      (a, b) => categories.indexOf(a.category) - categories.indexOf(b.category),
    )
    .map((item): Item => {
      const plain = !item.id.startsWith("nox.preset.");
      return {
        ...item,
        name: plain ? item.component : item.id,
        words: `${plain ? "" : item.component} ${words[plain ? item.component : item.id] ?? ""}`,
      };
    });
/** The plain elements of HTML. */
const htmlItems = () =>
  insertable.map(
    (tag): Item => ({
      name: tag,
      label: `<${tag}>`,
      component: tag,
      category: "HTML",
      words: `${/^h\d$/.test(tag) ? "heading title" : (tagWords[tag] ?? "")} element tag`,
    }),
  );
/** What can be inserted comes first in each group. */
const appItems = () =>
  appProject()
    .components.slice()
    .sort((a, b) => Number(!!a.problem) - Number(!!b.problem))
    .flatMap((c): Item[] => {
      if (c.hidden) return [];
      const item = {
        component: c.name,
        category: c.group,
        description: `${c.name} from ${c.modules[0].replace(/^\//, "")}`,
        words: `${c.name} app own`,
        problem: c.problem,
      };
      return [
        { ...item, name: c.id, label: c.label },
        ...(c.presets ?? []).map((p, i) => ({
          ...item,
          name: p.id,
          label: c.presetLabels[i],
          problem: undefined,
        })),
      ];
    });
let known: { app: unknown; items: Item[] } | undefined;
/** Everything that can be inserted, what belongs to the app first. Presets have their id as name. */
export const items = () => {
  if (known?.app !== appInfo())
    known = {
      app: appInfo(),
      items: [...appItems(), ...catalogItems(), ...htmlItems()],
    };
  return known.items;
};
/** Whether a layer takes something new, so that the canvas and the dialogs offer to add to it. */
export const takesAny = (layers: readonly Layer[], layer: Layer) =>
  !!layer.container &&
  !isInline(layer) &&
  items().some(({ name, problem }) => !problem && fits(layers, layer, name));

const plain = (text: string) => text.toLowerCase().replace(/[\s<>/]/g, "");
export const search = (query: string) => ranked(query).map(({ item }) => item);
/**
 * What the query names, best first: by its whole name, by the start of a name, by another word for
 * it, by a mention.
 */
export const ranked = (query: string): { item: Item; rank: number }[] => {
  const parts = query
    .toLowerCase()
    .split(/[\s<>/]+/)
    .filter(Boolean);
  if (!parts.length) return items().map((item) => ({ item, rank: 0 }));
  const all = parts.join(" ");
  return items()
    .flatMap((item) => {
      const label = item.label.toLowerCase();
      const names = `${label} ${item.component} ${item.words}`.toLowerCase();
      // "TextField" and "text field" are the same to whoever types them.
      const text = `${names} ${item.category} ${label.replaceAll(" ", "")}`;
      if (!parts.every((part) => text.toLowerCase().includes(part))) return [];
      // An arrangement is not what its component is called.
      const isExact =
        plain(label) === plain(all) ||
        (!item.name.startsWith("nox.preset.") &&
          plain(item.component) === plain(all));
      const rank = isExact
        ? item.category === "HTML"
          ? 1
          : 0
        : label.startsWith(all)
          ? 2
          : names.split(/\s+/).includes(all)
            ? 3
            : 4;
      return [{ item, rank }];
    })
    .sort((a, b) => a.rank - b.rank);
};
