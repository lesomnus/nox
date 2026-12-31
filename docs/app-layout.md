# Building a resource console

Start with **Layout / Resource pages** in Storybook. The example includes a
searchable list, a detail view, loading, empty and failed requests, a retry
action and another page of rows. Import the stylesheet once, remove the
document body's default margin, and mount one AppShell inside the app's theme
and UI providers.

## Composition

```tsx
import "@lesomnus/nox/styles.css";
import {
  AppShell,
  ListPage,
  PageToolbar,
  PageSearch,
  ResourceLink,
  ResourceTable,
  TableRow,
  TableCell,
} from "@lesomnus/nox";

const columns = [
  { key: "name", header: "Name", width: 208 },
  { key: "description", header: "Description", width: 280, grow: true },
  { key: "created", header: "Created", width: 184 },
];

function Projects({ navigation, rows, query, setQuery, loading, addButton }) {
  return (
    <AppShell navigation={navigation}>
      <ListPage
        toolbar={
          <PageToolbar
            center={
              <PageSearch
                aria-label="Search projects"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            }
            actions={addButton}
          >
            Projects
          </PageToolbar>
        }
      >
        <ResourceTable
          label="Projects"
          columns={columns}
          pending={loading}
          empty={rows.length ? null : "No projects"}
        >
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell>
                <ResourceLink href={row.href} detail={row.alias}>
                  {row.name || "—"}
                </ResourceLink>
              </TableCell>
              <TableCell>{row.description}</TableCell>
              <TableCell>
                <time dateTime={row.created}>{row.dateLabel}</time>
              </TableCell>
            </TableRow>
          ))}
        </ResourceTable>
      </ListPage>
    </AppShell>
  );
}
```

Keep AppShell mounted when changing routes. For a detail route replace the
ListPage child with a DetailPage. Put the back action in the leading slot and
the record title in the center. Let the [section group](section-layout.md)
own the corners between sections. DetailPage owns the scroll viewport.

```tsx
<DetailPage
  scrollbarLabel="Project details"
  toolbar={
    <PageToolbar center={title} actions={editButton}>
      {backButton}
    </PageToolbar>
  }
>
  <SectionGroup>
    <Section>{profile}</Section>
    <Section>{members}</Section>
  </SectionGroup>
</DetailPage>
```

## Small screens

AppShell keeps the navigation beside the content at every width. On a phone, hide it
with a media query and put the same content into a `Drawer` behind a button with a menu
icon. [An app shell](primitives.md#an-app-shell) is a complete page that does this.

## Tables on a phone

A `ResourceTable` scrolls sideways when its columns do not fit. With `collapseAt` its rows
become list items while the table is that wide or narrower, by its own width and not the
one of the window. Rows, selection and focus stay, because only the arrangement changes.
`narrow` says what becomes of each column:

| `narrow`      | In the narrow layout                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| `"primary"`   | On the first line. The first one with `grow` is the title. Those before it lead, and those after it are at the end |
| `"secondary"` | Below the title and in line with it, muted, with a dot between two of them. An empty one leaves no gap             |
| `"details"`   | Not shown until somebody presses the button at the end of the row. Then each is a line with the name of its column |
| `"hidden"`    | Not shown                                                                                                          |

Without `narrow` the first column is primary and the others are secondary.

```tsx
<ResourceTable
  label="Assets"
  collapseAt={560}
  columns={[
    { key: "pick", header: selectAll, width: 24, narrow: "primary" },
    { key: "tag", header: "Tag", width: 100 },
    { key: "name", header: "Name", width: 220, grow: true, narrow: "primary" },
    { key: "state", header: "State", width: 80, narrow: "primary" },
    { key: "place", header: "Place", width: 170, grow: true },
    { key: "id", header: "ID", width: 110, narrow: "hidden" },
  ]}
>
  {rows}
</ResourceTable>
```

- What leads, such as a checkbox, keeps the `width` of its column, so that all titles are in
  line. What is at the end, such as a badge or buttons, is as wide as its content.
- The names of the columns are not shown, but a screen reader still has them. A header with
  a control stays: a `Checkbox` with an `aria-label` that chooses all shows that label.
- A secondary value has no header beside it, so choose values that say what they are, or
  give the column `narrowLabel`. It puts the name of the column before the value: "Due
  2 March". A text is another name, such as `narrowLabel="due"`. The app does not need to
  know if the table is narrow.
- A cell without a text, or with only a dash, is left out. `narrowEmpty` names other values
  that say nothing there, such as `narrowEmpty="0"`.
- A link among the values below has no arrow. The title has two lines before it is cut.

### Many figures

A report has more columns than a phone can say in one line. Leave the two or three that
matter as they are, and give the others `narrow: "details"`:

```tsx
columns={[
  { key: "type", header: "Type", width: 200, grow: true },
  { key: "total", header: "Total", width: 80, narrow: "primary" },
  { key: "used", header: "In use", width: 80 },
  { key: "repair", header: "In repair", width: 80, narrow: "details" },
  { key: "lost", header: "Lost", width: 80, narrow: "details" },
]}
```

Each row gets a button that shows them. A row without a value in them has none. A `header`
that is an element needs a `label`, which names its value there.

### Sorting

`sortable` makes a button of the header of a column. In the narrow layout one menu above
the rows takes the place of these buttons. Sort the rows yourself, or let the server do it:

```tsx
<ResourceTable
  label="Assets"
  collapseAt={560}
  sort={sort}
  onSortChange={setSort}
  columns={[
    { key: "name", header: "Name", width: 220, grow: true, sortable: true },
    { key: "bought", header: "Bought", width: 110, sortable: true },
  ]}
>
  {rows}
</ResourceTable>
```

`sort` is `{ key, direction }` with `"ascending"` or `"descending"`. A `header` that is an
element needs a `label` for the menu. With one sortable column there is a button and no
menu. `sortDescendingFirst` starts with the latest or the largest, such as for a date.

### Figures in columns

`align="end"` of a column puts its header and its cells at the end, with digits of equal
width and a gap before a text that follows. The cells need nothing. In the narrow layout
only what is at the end of the first line keeps it.

```tsx
{ key: "total", header: "Total", width: 80, align: "end" }
```

### In place of a List

An app that asks the window if it is narrow, and then draws a `List` in place of the table,
can drop both. The rows of the table become the list, with the same links and handlers:

```tsx
<ResourceTable
  label="Assets"
  query={assets}
  empty="No assets"
  collapseAt={760}
  columns={[
    { key: "name", header: "Name", width: 220, grow: true, narrow: "primary" },
    { key: "state", header: "State", width: 80, narrow: "primary" },
    { key: "place", header: "Place", width: 170 },
    { key: "bought", header: "Bought", width: 110, narrow: "hidden" },
  ]}
>
  {assets.data?.map((asset) => (
    <TableRow key={asset.id} onClick={() => open(asset.id)}>
      …
    </TableRow>
  ))}
</ResourceTable>
```

`collapseAt` is the width of the table and not of the window: a page that is a phone's below
800px, with 20px at both sides, has a table of 760px there.

## A table in a page that scrolls

A `ResourceTable` fills its place and scrolls in it, as a `ListPage` wants it. On a page with
other parts that scrolls itself, `fillHeight={false}` makes it as high as its rows. It then
scrolls only sideways, and its header goes with the page.

```tsx
<Stack gap="sm">
  <SectionHeading title="Bookings" />
  <ResourceTable
    label="Bookings"
    fillHeight={false}
    columns={columns}
    query={bookings}
  >
    {rows}
  </ResourceTable>
</Stack>
```

## Filters and tabs on a phone

Put the filters above a list into a [`FilterBar`](filter-bar.md), which hides them behind a
button in a narrow place. [`Tabs`](tabs.md) scroll sideways by themselves.

## Layout responsibilities

| Nox supplies                                                | The app supplies                                            |
| ----------------------------------------------------------- | ----------------------------------------------------------- |
| A viewport and a bounded workspace                          | Navigation width, content, mobile toggle and route history  |
| Centered search and trailing actions with common gutters    | Labels, search logic, action handlers and overflow menu     |
| Table density, section corners, scrollbar and loading cells | Fields, widths, row content, selection and sorting          |
| A native link with an optional second line and icon         | Real href, label, alias, router integration and permissions |
| A next-page observer and keyboard-accessible button         | Cursor, deduplication and fetch lifecycle                   |

The toolbar and body use the same horizontal inset. At the default scale the
page toolbar is at least 42px tall, the gap above content is 8px, and the
horizontal inset changes from 36px to 12px at a workspace width of 650px.
A standalone PageToolbar keeps its original defaults. Use short leading
labels and move secondary actions into ActionMenu when space is tight.
Use the leading slot for a menu toggle on narrow screens. Pass the navigation
landmark to AppShell only while open, as in the List story. The workspace
then fills the available width. The Long Detail story demonstrates scrolling
a large group of sections while keeping the toolbar visible.

Render ResourceTable directly under ListPage. It is as high as its rows, up to the height
of the page, and what is below it, such as a `Pagination`, has a gap around it. Give at least one column
`grow: true` to absorb surplus width. Each column retains its minimum width
and the table scrolls horizontally on narrow screens. With no growing column,
the table keeps its specified width. Use [TableSection](table.md) directly
for bespoke headers and multi-row column groups.

ResourceLink uses [LinkButton](link-button.md) in table mode. The right arrow
opens a record in the current collection. Use `direction="up-right"` for a
related collection, `icon` for a resource kind and `leading` for a custom
leading element. Preserve modified clicks when handling route changes.
Without `href` and with `onClick` it is a button with the same look and no arrow, for the
name of a record that opens a dialog. `plain` leaves out its surface.

## Data states

- Pass what reads the rows as `query`, with `data`, `error` and `refetch`. The table knows
  from it when to show skeleton rows, the error and "Retry". `pending`, `error` and
  `onRetry` do the same one by one, and win over `query`.
- Keep columns mounted while loading. Pass `pending` for skeleton rows.
- `empty` is shown when nothing is pending or failed and there are no children. A
  component that returns no row counts as a child, so map the rows in the table itself.
- Pass a user-facing `error` and `onRetry` for failed reads. It is an
  [`Alert`](alert.md) in the table with a "Retry" button. Keep previously
  loaded rows mounted when a later page fails.
- Loading rows are as high as rows with one line, so nothing moves when the data comes.
  Rows do move when a search has other results. A press that starts on one row and ends on
  another opens neither, so set `aria-busy` while old rows are shown, and wait for it in
  tests.
- "Retry" and "Load more" come from [`UIProvider`](../README.md#translation).
- Provide `onMore` while another cursor is available. During the request,
  switch to `pending`. For independently queried pages render a
  `ResourceTableStatus` with the matching `colSpan` inside the last page.
  Use one pagination trigger per table.

## Review checklist for developers and coding agents

1. Start with the public composition above. Check the app's installed Nox
   revision before comparing two screens.
2. Leave height, padding, radius, typography and colors on Nox components at
   their defaults unless the design explicitly asks for a change. Avoid
   application selectors such as `.page td`, `.page button` and selectors
   targeting the internals of a scroll area. Scope resets to native controls
   owned by the app. Prefer a shared variant for repeated exceptions.
3. Compare a normal row against a plain Nox table using identical content.
   At the default scale a one-line row occupies 46px including its gap, the
   header is 32px, the link surface is 40px and ordinary cells use 13px text.
   Measure the visible link title separately. It is as large as the text of the cell. Multiline content
   may legitimately increase the row height.
4. Check header positions before and after loading, first and last cell
   insets, a long name, empty and failed reads, keyboard navigation, a narrow
   viewport and scrolling to the last row. Check that the document itself
   stays still as the body scrolls.
