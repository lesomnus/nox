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

Render ResourceTable directly under ListPage. Give at least one column
`grow: true` to absorb surplus width. Each column retains its minimum width
and the table scrolls horizontally on narrow screens. With no growing column,
the table keeps its specified width. Use [TableSection](table.md) directly
for bespoke headers and multi-row column groups.

ResourceLink uses [LinkButton](link-button.md) in table mode. The right arrow
opens a record in the current collection. Use `direction="up-right"` for a
related collection, `icon` for a resource kind and `leading` for a custom
leading element. Preserve modified clicks when handling route changes.

## Data states

- Keep columns mounted while loading. Pass `pending` for skeleton rows.
- Pass `empty` only after a successful empty result. The component accepts
  arbitrary row children and does not infer the result count from them.
- Pass a user-facing `error` and `onRetry` for failed reads. Keep previously
  loaded rows mounted when a later page fails.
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
   header is 28px, the link surface is 40px and ordinary cells use 11px text.
   Measure the visible link title separately. It uses 1rem. Multiline content
   may legitimately increase the row height.
4. Check header positions before and after loading, first and last cell
   insets, a long name, empty and failed reads, keyboard navigation, a narrow
   viewport and scrolling to the last row. Check that the document itself
   stays still as the body scrolls.
