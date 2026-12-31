import type { Category } from "./component";
import type { components } from "./components";
import type { primitives } from "./primitives";

type Name = keyof typeof primitives | keyof typeof components;
type Snippet = (tag: string) => string;

const element =
  (attributes = "", content = ""): Snippet =>
  (tag) =>
    content
      ? `<${tag}${attributes && ` ${attributes}`}>${content}</${tag}>`
      : empty(attributes)(tag);
const empty =
  (attributes = ""): Snippet =>
  (tag) =>
    `<${tag}${attributes && ` ${attributes}`} />`;

/**
 * One insertable starting point per component. Snippets import nothing but the
 * component itself. A required callback starts as a no-op for the app to bind. A
 * length that is the same as a token is that token, and a default is left out.
 */
export const presets = {
  Text: element("", "Text"),
  Stack: element('gap="sm"'),
  Box: element('padding="md"'),
  Grid: element('columns={2} gap="sm"'),
  GridItem: element(),
  Divider: empty(),
  Spacer: empty(),
  Button: element('type="button"', "Button"),
  Layer: element("height={120}"),
  LayerItem: element('anchor="top-right" padding="sm"'),
  AspectRatio: element('ratio="16 / 9"'),
  Image: empty('alt="" width={96} height={96}'),
  Icon: empty('name="add"'),
  Container: element("maxWidth={720}"),
  LinkButton: element('href="#"', "Link"),
  Checkbox: empty('aria-label="Option"'),
  Radio: empty('aria-label="Option"'),
  Switch: empty('label="Setting" checked={false} onChange={() => {}}'),
  SegmentedControl: empty(
    'label="View" value="one" options={[{ value: "one", label: "One" }, { value: "two", label: "Two" }]} onChange={() => {}}',
  ),
  ValueMenu: empty(
    'label="Option" value="one" options={[{ value: "one", label: "One" }, { value: "two", label: "Two" }]} choose={() => {}}',
  ),
  DatePicker: empty('label="Date" placeholder="Choose a date"'),
  Form: element(),
  FormField: element('label="Label"', "<input />"),
  Dialog: element("open={false} onClose={() => {}}"),
  DialogHeader: element(),
  DialogTitle: element("", "Title"),
  DialogDescription: element("", "Description"),
  DialogBody: element(),
  DialogFooter: element(),
  Drawer: element("open={false} onClose={() => {}}"),
  Tabs: empty(
    'aria-label="Views" value="one" items={[{ id: "one", label: "One" }, { id: "two", label: "Two" }]} onValueChange={() => {}}',
  ),
  AppShell: element(),
  PageToolbar: element("", "Title"),
  PageSearch: empty('aria-label="Search"'),
  ListPage: element(),
  DetailPage: element(),
  SectionLayout: element(),
  SectionGroup: element(),
  SectionColumn: element(),
  Section: element('aria-label="Section"'),
  SectionHeading: empty('title="Section"'),
  SectionScrollArea: element('scrollbarLabel="Scroll section"', "Content"),
  TableSection: element('aria-label="Records"'),
  TableScrollArea: element('scrollbarLabel="Scroll records"', "{null}"),
  Table: element('aria-label="Records"'),
  TableCaption: element("", "Records"),
  TableHeader: element(),
  TableBody: element(),
  TableFooter: element(),
  TableRow: element(),
  TableHead: element("", "Name"),
  TableCell: element("", "Value"),
  ResourceTable: element(
    'label="Records" columns={[{ key: "name", header: "Name", width: 200, grow: true }]}',
  ),
  ResourceLink: element('href="#"', "Record"),
  ScrollArea: element('scrollbarLabel="Scroll content"', "Content"),
  SplitLayout: empty(
    'node={{ kind: "pane", id: "main" }} renderPane={(id) => id} onResize={() => {}}',
  ),
  Skeleton: empty('width="60%"'),
  Progress: empty('aria-label="Progress" value={40}'),
  Avatar: empty('name="Mina"'),
  PageTransition: element(),
  Comment: element(
    'author="Mina" metadata="09:00"',
    "Can you review the chart?",
  ),
  CommentActions: element(),
  CommentReactions: empty(
    'reactions={{ "👍": 2, "🎉": 1 }} myReactions={["👍"]} onToggle={() => {}}',
  ),
  ReactionPicker: empty('choices={["👍", "🎉", "❤️"]} onToggle={() => {}}'),
  CommentThread: element("count={1} expanded onExpandedChange={() => {}}"),
  CommentDateDivider: empty('value="2026-06-04T09:00:00"'),
  Mention: element("", "@Alex"),
  CommentComposer: empty(
    'label="Write a comment" submitLabel="Send" value="" onChange={() => {}} onSubmit={() => {}}',
  ),
  CommentFormatToolbar: empty(
    'items={[{ label: "Bold", value: "**", icon: "B" }, { label: "Italic", value: "_", icon: "I" }]} onSelect={() => {}}',
  ),
  Badge: element("", "Active"),
  Stat: empty(
    'label="Active members" value="1,284" delta="4%" direction="up" tone="success" description="since last week"',
  ),
  StatGroup: element('aria-label="Overview"'),
  EmptyState: empty(
    'title="Nothing here yet" description="Say what appears here, and how."',
  ),
  Alert: element(
    'title="A new version is ready"',
    "Reload the page to get it.",
  ),
  List: element('aria-label="Members"'),
  ListItem: empty('title="Mina"'),
  MediaCard: empty('title="Title" description="Say what this is."'),
  PageHeader: empty('title="Page" description="Say what this page is for."'),
  SwitchField: empty('label="Setting" checked={false} onChange={() => {}}'),
  CheckboxField: empty('label="Option"'),
  SettingSection: element('title="Contact" description="How we reach you."'),
  DangerZone: element('title="Danger zone"'),
  DangerZoneRow: empty('label="Delete this workspace"'),
  Pagination: empty("page={1} pages={3} onPageChange={() => {}}"),
  Actions: empty(
    'items={[{ label: "Edit", variant: "solid" }, { label: "Duplicate" }, { label: "Archive" }]}',
  ),
  FilterBar: element('label="Filters"'),
  Disclosure: element(
    'summary="What it is about." label="Details"',
    "What few people need.",
  ),
  Spinner: element("", "Loading…"),
  Breadcrumbs: element(),
  Breadcrumb: element('href="#"', "Page"),
  Meter: empty('label="Storage" value={42} valueText="42 of 100 GB"'),
  BarList: empty(
    'aria-label="Assets by type" items={[{ label: "Laptop", value: 24 }, { label: "Monitor", value: 16 }, { label: "Phone", value: 5 }]}',
  ),
  NumberField: empty('label="Quantity"'),
  Tree: element('aria-label="Places" defaultExpanded="all"'),
  TreeItem: empty('value="item" title="Title"'),
  DateField: empty('label="Date"'),
  TimeField: empty('label="Time"'),
  DateTimeField: empty('label="Date and time"'),
  FileField: empty('label="File"'),
} satisfies Record<Name, Snippet>;

/**
 * What an inserted component holds at first, where an empty one would show nothing. Catalog
 * components with literal properties, as in a `paste`, or with a handler that does nothing yet. A
 * property that takes elements can hold one.
 */
export const starters: Partial<Record<Name, string>> = {
  Dialog: `<DialogHeader>
  <DialogTitle>Dialog title</DialogTitle>
</DialogHeader>
<DialogBody>
  <Text>Say what this dialog is about.</Text>
</DialogBody>
<DialogFooter>
  <Button type="button">Close</Button>
</DialogFooter>`,
  Drawer: `<Stack gap="md" padding="lg">
  <Text weight="semibold">Drawer title</Text>
  <Text>Say what this drawer is about.</Text>
</Stack>`,
  Section: `<SectionHeading title="Section" />
<Stack gap="sm">
  <Text>Say what this section is about.</Text>
</Stack>`,
  // A section next to a taller one would spread its rows otherwise.
  SectionColumn: `<Section aria-label="Section" style={{ alignContent: "start" }}>
  <SectionHeading title="Section" />
  <Text>Say what this section is about.</Text>
</Section>`,
  Table: `<TableHeader>
  <TableRow>
    <TableHead>Name</TableHead>
    <TableHead>Owner</TableHead>
    <TableHead>Status</TableHead>
  </TableRow>
</TableHeader>
<TableBody>
  <TableRow>
    <TableCell>Atlas</TableCell>
    <TableCell>Lin Park</TableCell>
    <TableCell>Active</TableCell>
  </TableRow>
  <TableRow>
    <TableCell>Beacon</TableCell>
    <TableCell>Noor Aziz</TableCell>
    <TableCell>Active</TableCell>
  </TableRow>
  <TableRow>
    <TableCell>Cinder</TableCell>
    <TableCell>Sam Rivera</TableCell>
    <TableCell>Archived</TableCell>
  </TableRow>
</TableBody>`,
  CommentActions: `<ReactionPicker choices={["👍", "🎉", "❤️"]} onToggle={() => {}} />`,
  CommentThread: `<Comment author="Alex" metadata="09:12">
  It has the numbers of today now.
</Comment>`,
  List: `<ListItem title="Mina" description="mina@example.com" />
<ListItem title="Alex" description="alex@example.com" />
<ListItem title="Noor" description="noor@example.com" />`,
  Tree: `<TreeItem value="house" title="House">
  <TreeItem value="kitchen" title="Kitchen" />
  <TreeItem value="study" title="Study" />
</TreeItem>
<TreeItem value="garden" title="Garden" />`,
  Breadcrumbs: `<Breadcrumb href="#">Projects</Breadcrumb>
<Breadcrumb href="#">Website</Breadcrumb>`,
  SettingSection: `<FormField label="Email">
  <input type="email" />
</FormField>`,
  DangerZone: `<DangerZoneRow
  label="Delete this workspace"
  description="Its projects are deleted with it. This cannot be undone."
  action={<Button type="button" variant="outline" danger>Delete</Button>}
/>`,
};

export type PaletteItem = {
  id: string;
  label: string;
  /** Export to import and insert. */
  component: Name;
  category: Category;
  description?: string;
  snippet: Snippet;
  /** What it holds after an `insert`. A `wrap` puts something else inside. */
  starter?: string;
};
/**
 * The elements of JSX as the catalog and the configuration of an app have it, in their order. Those
 * in the properties of another one count as inside of it.
 */
export function elementsIn(jsx: string) {
  const found: { name: string; depth: number }[] = [];
  let depth = 0;
  // Text in quotes can have anything. An element starts right before a name or as a fragment.
  for (const [token, name] of jsx.matchAll(
    /"[^"]*"|<\/|\/>|<([A-Za-z][\w.-]*|(?=>))/g,
  )) {
    if (name !== undefined) found.push({ name, depth: depth++ });
    else if (token === "</" || token === "/>") depth--;
  }
  return found;
}
const item = (
  id: string,
  label: string,
  component: Name,
  description: string,
  snippet: Snippet,
  category: Category = "Layout",
  starter?: string,
): PaletteItem => ({
  id: `nox.preset.${id}`,
  label,
  component,
  category,
  description,
  snippet,
  ...(starter && { starter }),
});

const avatar = (letter: string) =>
  `avatar={
    <Stack
      align="center"
      justify="center"
      width="fill"
      height="fill"
      radius="full"
      background="raised"
    >
      <Text size="sm">${letter}</Text>
    </Stack>
  }`;

/** Familiar names for arrangements that need no component of their own. */
export const layoutPresets: readonly PaletteItem[] = [
  item(
    "row",
    "Row",
    "Stack",
    "Children side by side",
    element('direction="row" align="center" gap="sm"'),
  ),
  item(
    "column",
    "Column",
    "Stack",
    "Children from top to bottom",
    element('gap="sm"'),
  ),
  item(
    "wrap",
    "Wrap",
    "Stack",
    "A row that continues on new lines, with separate gaps",
    element('direction="row" wrap rowGap="sm" columnGap="xs"'),
  ),
  item(
    "center",
    "Center",
    "Stack",
    "Content in the middle of an area",
    element('align="center" justify="center" height={160}'),
  ),
  item(
    "align",
    "Align",
    "Stack",
    "Content at one edge of an area",
    element('direction="row" align="start" justify="end"'),
  ),
  item(
    "padding",
    "Padding",
    "Box",
    "Space around content",
    element('padding="md"'),
  ),
  item(
    "sized-box",
    "Fixed size",
    "Box",
    "A fixed width and height",
    element("width={96} height={96}"),
  ),
  item(
    "expanded",
    "Fill",
    "Box",
    "Always takes its share of the free space",
    element('width="fill"'),
  ),
  item(
    "flexible",
    "Shrink",
    "Box",
    "Hugs its content and shrinks when space runs out",
    element("shrink={1} minWidth={0}"),
  ),
  item(
    "split",
    "Split 1:2",
    "Grid",
    "Two columns that become one below 480px",
    element(
      'columns={["1fr", "2fr"]} gap="md" below={{ width: 480, columns: 1 }}',
    ),
  ),
  item(
    "card",
    "Card",
    "Box",
    "A surface with a border that sets its content apart",
    element('padding="lg" radius="lg" background="surface" border="line"'),
    "Layout",
    `<Stack gap="xs">
  <Text variant="subheading">Card title</Text>
  <Text variant="muted">Say what this card is about.</Text>
</Stack>`,
  ),
  item(
    "badge",
    "Pill",
    "Box",
    "A round box for a short text. A Badge has the colors of a status",
    element(
      'width="hug" paddingX="sm" radius="full" background="raised" border="line"',
    ),
    "Text",
    `<Text variant="caption">New</Text>`,
  ),
  item(
    "price",
    "Price",
    "Text",
    "A number that stands out",
    element('size="2xl" weight="semibold"', "$29"),
    "Text",
  ),
  item(
    "avatar",
    "Round image",
    "Image",
    "A picture cut to a circle",
    empty('alt="" width={40} height={40} radius="full" placeholder="raised"'),
    "Media",
  ),
  item(
    "person",
    "Avatar and name",
    "Stack",
    "Who a row of a table or a list is about",
    element('direction="row" align="center" gap="sm"'),
    "Data",
    `<Avatar name="Mina" />
<Text>Mina</Text>`,
  ),
  item(
    "title",
    "Title",
    "Text",
    "The name of the page, as its first heading",
    element('variant="title" as="h1"', "Title"),
    "Text",
  ),
  item(
    "heading",
    "Heading",
    "Text",
    "The heading of a section",
    element('variant="heading" as="h2"', "Heading"),
    "Text",
  ),
  item(
    "text-field",
    "Text field",
    "FormField",
    "A labeled native text input",
    presets.FormField,
    "Controls",
  ),
  item(
    "text-area",
    "Text area",
    "FormField",
    "A labeled native input for several lines",
    element('label="Label"', "<textarea rows={3} />"),
    "Controls",
  ),
  item(
    "checkbox-field",
    "Checkbox below a label",
    "FormField",
    "A checkbox with its label above it, like the fields around it",
    element('label="Option"'),
    "Controls",
    `<Checkbox aria-label="Option" />`,
  ),
  item(
    "menu-field",
    "Menu field",
    "FormField",
    "A menu of values with a label that everybody sees",
    element('label="Option"'),
    "Controls",
    `<ValueMenu label="Option" value="one" options={[{ value: "one", label: "One" }, { value: "two", label: "Two" }]} choose={() => {}} />`,
  ),
  item(
    "setting-row",
    "Setting row",
    "Stack",
    "A switch with a label that everybody sees",
    element(
      'direction="row" align="center" justify="space-between" gap="md" wrap',
    ),
    "Controls",
    `<Text width="fill" minWidth={80}>Setting</Text>
<Switch label="Setting" checked={false} onChange={() => {}} />`,
  ),
  item(
    "section-columns",
    "Section columns",
    "SectionGroup",
    "Sections side by side, below each other when the group is 400px wide or less",
    element('columns="2fr 3fr" collapseAt={400}'),
    "Sections",
    `<SectionColumn>
  <Section aria-label="Profile" style={{ alignContent: "start" }}>
    <SectionHeading title="Profile" />
    <Text>Say who this is about.</Text>
  </Section>
  <Section aria-label="Contact" style={{ alignContent: "start" }}>
    <SectionHeading title="Contact" />
    <Text>Say where they are.</Text>
  </Section>
</SectionColumn>
<SectionColumn>
  <Section aria-label="Activity" style={{ alignContent: "start" }}>
    <SectionHeading title="Activity" />
    <Text>Say what happened last.</Text>
  </Section>
  <Section aria-label="Notes" style={{ alignContent: "start" }}>
    <SectionHeading title="Notes" />
    <Text>Say what else to know.</Text>
  </Section>
</SectionColumn>`,
  ),
  item(
    "figures",
    "Figures",
    "Grid",
    "Cards with a number and how it changed, fewer in a row when it is narrow",
    element(
      'columns={3} gap="md" below={[{ width: 560, columns: 2 }, { width: 320, columns: 1 }]}',
    ),
    "Data",
    `<Box padding="lg" radius="lg" background="surface">
  <Stat label="Active members" value="1,284" delta="4%" direction="up" tone="success" description="since last week" />
</Box>
<Box padding="lg" radius="lg" background="surface">
  <Stat label="Median response" value="128" unit="min" delta="8%" direction="up" tone="danger" description="since last week" />
</Box>
<Box padding="lg" radius="lg" background="surface">
  <Stat label="Open tickets" value="9" delta="3" direction="down" tone="success" description="since last week" />
</Box>`,
  ),
  item(
    "discussion",
    "Discussion",
    "Stack",
    "Comments with reactions, a reply and a field for the next one",
    element(),
    "Discussion",
    `<Comment
  author="Mina"
  ${avatar("M")}
  metadata="09:00"
  actions={
    <CommentActions>
      <ReactionPicker choices={["👍", "🎉", "❤️"]} onToggle={() => {}} />
    </CommentActions>
  }
  reactions={
    <CommentReactions
      reactions={{ "👍": 2, "🎉": 1 }}
      myReactions={["👍"]}
      onToggle={() => {}}
    />
  }
>
  Can you review the chart?
</Comment>
<CommentThread count={1} expanded onExpandedChange={() => {}}>
  <Comment
    author="Alex"
    ${avatar("A").replaceAll("\n", "\n  ")}
    metadata="09:12"
    replyTo={<Mention>@Mina</Mention>}
  >
    It has the numbers of today now.
  </Comment>
</CommentThread>
<Comment
  author="Noor"
  ${avatar("N")}
  metadata="09:30"
>
  Thanks, I will share it with the team.
</Comment>
<CommentComposer
  label="Write a comment"
  submitLabel="Send"
  value=""
  onChange={() => {}}
  onSubmit={() => {}}
/>`,
  ),
];
