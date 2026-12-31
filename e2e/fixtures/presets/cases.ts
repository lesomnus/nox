import { components, palette } from "../../../tooling/catalog/index";

const used = new Set<string>();

/**
 * What Studio inserts for an entry of its palette. `inside` replaces what the entry starts with,
 * as somebody who fills it does. `more` are attributes that they add.
 */
function use(name: string, inside?: string, more = "") {
  const item =
    palette.find(({ id }) => id === `nox.preset.${name}`) ??
    palette.find(
      ({ id }) => id === components[name as keyof typeof components]?.id,
    );
  if (!item) throw new Error(`No palette entry ${name}`);
  used.add(item.id);
  const tag = item.component;
  const code = item.snippet(tag).replace(`<${tag}`, `<${tag} ${more}`);
  const content = inside ?? item.starter;
  if (content === undefined) return code;
  const open = code.endsWith("/>")
    ? `${code.slice(0, -2)}>`
    : code.slice(0, code.lastIndexOf(`</${tag}>`)).replace(/>[^>]*$/, ">");
  return `${open}${content}</${tag}>`;
}

const block = (width: number, height = 20) =>
  `<div style={{ width: ${width}, height: ${height} }} />`;
const long =
  "Quarterly accessibility review for the shared component library and its documentation";
const photo =
  'src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22320%22 height=%22180%22/%3E"';
const table = (rows: string) =>
  use(
    "TableSection",
    use(
      "TableScrollArea",
      use(
        "Table",
        use("TableCaption") +
          use("TableHeader", use("TableRow", use("TableHead"))) +
          rows +
          use("TableFooter", use("TableRow", use("TableCell", "Total"))),
      ),
    ),
  );

/**
 * Layouts that are put together from the palette only. `handwritten.tsx` has the same ones, and
 * the test compares where everything is.
 */
export const cases: Record<string, string> = {
  row: use("row", block(40) + block(60, 32) + block(20)),
  column: use("column", block(40) + `<div>${long}</div>` + block(20)),
  wrap: use("wrap", block(90).repeat(9)),
  center: use("center", block(120)),
  align: use("align", block(120), "height={80}"),
  padding: use("padding", `<div>${long}</div>`),
  "sized box": use("row", use("sized-box", block(20)) + block(30)),
  "expanded, short": use("row", use("expanded", "Lin") + block(96)),
  "expanded, long": use("row", use("expanded", long) + block(96)),
  "expanded twice, 1:2": use(
    "row",
    use("expanded") + `<Box width="fill" grow={2} />`,
  ),
  "flexible, short": use("row", use("flexible", "Lin") + block(96)),
  "flexible, long": use(
    "row",
    use("flexible", long) + use("sized-box", block(20)),
  ),
  split: use("split", `<div>${long}</div>` + block(30, 40)),

  "title and action": use(
    "row",
    use("Text", long, 'as="h2" variant="heading" width="fill" truncate') +
      use("sized-box", use("Button", "Save")).replace(" height={96}", ""),
  ),
  "title, spacer and actions": use(
    "row",
    use("Text", "Profile") + use("Spacer") + use("Button") + block(24),
  ),
  "wrapping tags": use(
    "wrap",
    [
      "Design",
      "Engineering",
      "Documentation",
      "Research",
      "Accessibility",
      "Release management",
    ]
      .map((tag) => use("Box", use("Text", tag)))
      .join(""),
  ),
  "badge over photo": use(
    "Layer",
    use("AspectRatio", use("Image", undefined, photo)) +
      use("LayerItem", use("Text", "In review")),
  ).replace("height={120}", ""),
  "split of a photo and its text": use(
    "split",
    use("AspectRatio") + use("Stack", use("Text", long) + use("Divider")),
  ),

  headings: use("column", use("title") + use("heading") + use("Text", long)),
  "fields in a row": use(
    "row",
    use("text-field", undefined, 'width="fill"') + use("Button"),
  ),

  card: use("card"),
  "card with other content": use("card", use("Text", long)),
  badge: use("row", use("badge") + use("Text", "Inbox")),
  "badge, long": use("badge", use("Text", long, 'variant="caption"')),
  price: use("row", use("price") + use("Text", "a month")),
  avatar: use(
    "row",
    use("avatar", undefined, photo) + use("expanded", use("Text", long)),
  ),
  "setting row": use("setting-row"),
  "setting row, long": use(
    "setting-row",
    use("Text", long, 'width="fill" minWidth={80}') + use("Switch"),
  ),

  stack: use("Stack", block(40) + block(60)),
  box: use("Box", block(40)),
  grid: use(
    "Grid",
    block(40) +
      use("GridItem", block(20, 40)) +
      use("GridItem", `<div>${long}</div>`, "span={2}"),
  ),
  layer: use(
    "Layer",
    use("LayerItem", block(30)) +
      use("LayerItem", block(30)).replace("top-right", "bottom-left"),
  ),
  divider: use("Stack", block(40) + use("Divider") + block(40)),
  image: use("Image", undefined, photo),
  icon: use("row", use("Icon") + use("Text")),
  container: use("Container", `<div>${long}</div>`),

  buttons: use(
    "row",
    use("Button") +
      use("LinkButton") +
      use("Checkbox") +
      use("Radio") +
      use("Switch"),
  ),
  choices: use(
    "column",
    use("SegmentedControl") +
      use("ValueMenu") +
      use("DatePicker") +
      use("Tabs") +
      use("PageSearch"),
  ),
  form: use(
    "Form",
    use("FormField") +
      use("text-field") +
      use("text-area") +
      use("checkbox-field") +
      use("menu-field"),
  ),
  status: use("column", use("Skeleton") + use("Progress")),
  // Shown, because nothing of a closed one has a place.
  dialog: use("Dialog").replace("open={false}", "open"),
  "dialog with a description": use(
    "Dialog",
    use("DialogHeader", use("DialogTitle") + use("DialogDescription")) +
      use("DialogBody", use("Text", long)) +
      use("DialogFooter", use("Button")),
  ).replace("open={false}", "open"),
  drawer: use("Drawer").replace("open={false}", "open"),

  comments: use(
    "column",
    use("CommentDateDivider") +
      use("Comment") +
      use(
        "Comment",
        `${use("Mention")} ${long}${use("CommentReactions")}`,
        `avatar={${use("sized-box", "", 'radius="full"').replaceAll("{96}", '"fill"')}}
        actions={${use("CommentActions")}}`,
      ) +
      use("CommentThread") +
      use("CommentThread", use("ReactionPicker")).replace(
        "expanded",
        "expanded={false}",
      ) +
      use(
        "CommentComposer",
        undefined,
        `toolbar={${use("CommentFormatToolbar")}}`,
      ),
  ),
  discussion: use("discussion"),

  sections: use(
    "SectionLayout",
    use(
      "SectionGroup",
      use("Section", use("SectionHeading") + use("Text", long)) +
        use("Section", use("SectionScrollArea")),
    ),
  ),
  "section columns": use("section-columns"),
  "section columns, nested": use(
    "section-columns",
    use(
      "SectionColumn",
      use("Section") + use("SectionGroup", use("Section").repeat(2)),
    ) + use("Section", long),
  ),
  avatars: use("row", use("Avatar") + use("Avatar", undefined, "size={64}")),
  "avatar and name": use("person", use("Avatar") + use("Text", "Mina")),
  "page transition": use("PageTransition", use("Text", long)),
  table: table(use("TableBody", use("TableRow", use("TableCell")))),
  "resource table": use(
    "ResourceTable",
    use("TableRow", use("TableCell", use("ResourceLink"))),
  ),
  "list page": use(
    "AppShell",
    use(
      "ListPage",
      use("PageToolbar", use("Text", "Projects")) + use("Text", long),
    ),
  ),
  "detail page": use(
    "AppShell",
    use(
      "DetailPage",
      use("PageToolbar") + use("SectionLayout", use("Section", "Body")),
    ),
  ),
  "scroll area": `<div style={{ height: 80 }}>${use(
    "ScrollArea",
    `<div style={{ height: 200 }}>${long}</div>`,
  )}</div>`,
  badges: use(
    "row",
    use("Badge") + use("Badge", undefined, 'dot tone="success"') + use("Text"),
  ),
  figures: use("figures"),
  stat: use("Stat"),
  "empty state": use("EmptyState"),
  alerts: use("column", use("Alert") + use("Alert", long, 'tone="danger"')),
  list: use("List") + use("List", use("ListItem"), 'size="compact" dividers'),
  "media card": use("Grid", use("MediaCard").repeat(2)),
  "page header": use("PageHeader"),
  "field rows": use("column", use("SwitchField") + use("CheckboxField")),
  "setting section":
    use("SettingSection") + use("SettingSection", use("SwitchField")),
  "danger zone": use("DangerZone") + use("DangerZone", use("DangerZoneRow")),
  pagination: use("Pagination"),
  breadcrumbs:
    use("Breadcrumbs") + use("Breadcrumbs", use("Breadcrumb").repeat(2)),
  tree: use("Tree") + use("Tree", use("TreeItem")),
  meter: use("Meter"),
  "bar list": use("BarList"),
  spinner: use("Spinner"),
  "filter bar": use("FilterBar") + use("FilterBar", block(120, 32).repeat(2)),
  actions: use("Actions"),
  disclosure: use("Disclosure"),
  "stat group": use("StatGroup", block(150, 32).repeat(3)),
  "input fields": use(
    "column",
    use("NumberField") +
      use("DateField") +
      use("TimeField") +
      use("DateTimeField") +
      use("FileField"),
  ),
  "split layout": `<div style={{ height: 80 }}>${use("SplitLayout")}</div>`,
};

/** Entries of the palette that no case has. */
export const unused = palette
  .filter(({ id }) => !used.has(id))
  .map(({ id }) => id);

/** The cases as a module, the way they stand in a file that Studio wrote. */
export const source = `import { ${[
  ...new Set(["Box", ...palette.map((item) => item.component)]),
].join(", ")} } from "@lesomnus/nox";
export const presets = {
${Object.entries(cases)
  .map(([name, code]) => `${JSON.stringify(name)}: () => <>${code}</>,`)
  .join("\n")}
};`;
