# Table

See [App layout](app-layout.md) for ResourceTable, ResourceTableStatus and ResourceLink.

Native table parts styled after cxz's project session list: a compact muted
header, 44px rows, fine separators and separate hover/selected backgrounds.
Import the parts from `@lesomnus/nox`.

```tsx
<Table aria-label="Sessions">
  <TableHeader>
    <TableRow>
      <TableHead>Name</TableHead>
      <TableHead>State</TableHead>
    </TableRow>
  </TableHeader>
  <TableBody>
    <TableRow selected={selected}>
      <TableCell>Workspace</TableCell>
      <TableCell>Working</TableCell>
    </TableRow>
  </TableBody>
</Table>
```

`Table`, `TableHeader`, `TableBody`, `TableFooter`, `TableRow`, `TableHead`,
`TableCell` and `TableCaption` render their corresponding HTML elements and
accept native attributes, events, `className`, `style` and refs. `TableHead`
defaults to `scope="col"`; use `scope="row"` for row headings. Column widths,
`colgroup`, `colSpan`, `rowSpan`, alignment (`align="right"` or `"center"`)
and contents remain caller-controlled. Table layout defaults to native `auto`;
set `style={{ tableLayout: "fixed" }}` when columns should have fixed widths.

The first and last cells in each row get an 8px outer inset by default. Interior
cell padding is 4px. For a row span that occupies an outer column, use
`--ui-table-cell-padding` on the corresponding edge of the next cell in rows that
share the span.

`TableRow.selected` sets the selected appearance and `aria-selected`. Selection
state, checkboxes, links, editing, sorting, pagination and row actions belong
to the caller. Rows do not become clickable or focusable automatically.
Use a real checkbox or button for keyboard-accessible interactions.
Use [`useRangeSelection`](range-selection.md) when checkbox pointer-down toggling,
drag painting and Shift ranges are needed; it keeps selection controlled.

`Table` defaults to `stickyHeader`. The entire `TableHeader` sticks within the
nearest scrolling ancestor, including multi-row headers. Use
`stickyHeader={false}` to disable it. The base table and header are transparent;
the sticky header uses backdrop blur while rows pass underneath it. Override
`--ui-table-background` if an opaque surface is needed.

For bounded scrolling, wrap the table in `TableScrollArea`. It accepts all
`ScrollArea` props, including `viewportRef`, `scrollbarLabel` and slot classes.
Set its `aria-label` and `role="region"` when it is a separately named region.
Its default height is 360px; override with `className`, `style.height` or
`--ui-table-viewport-height`. Give the table a `minWidth` if narrow viewports
should scroll horizontally. Horizontal overflow shows a visible scrollbar with
pointer dragging, Left/Right, PageUp/PageDown and Home/End navigation. Its space
is reserved below the viewport so it does not cover the last row. Set
`horizontalScrollbar={false}` to hide it, or `horizontalScrollbarLabel` to
customize its accessible name. The table can also be used without any wrapper.

Use `TableSection` for an edge-to-edge table on a Section surface. In a
height-constrained slot, `fillHeight` makes the section and its
`TableScrollArea` fill the available height. Other children can sit above or
below the scrolling area, and the table keeps its usual row heights when
there are few rows. An intervening wrapper should be a flex column that
can grow and shrink. Omit `fillHeight` for a section that follows its content.

```tsx
<TableSection fillHeight aria-label="Project sessions">
  <TableScrollArea role="region" aria-label="Session list">
    <Table>{/* headers and rows */}</Table>
  </TableScrollArea>
</TableSection>
```

See **Components/Table → Filled Section** for a fixed-height example.

Optional `TableCaption` names/describes the table; `TableFooter` displays totals
or summaries. Empty/loading states can use a `TableCell` with `colSpan` and
caller-provided content; pass `aria-busy` to `Table` while loading. The Loading
story uses reusable `Skeleton` placeholders per cell, with one loading status
for the whole table. Selectable account links use `LinkButton`.

## Text size

A value is 13px and a header 12px, with the text of the page at 16px. Everything that shows
data has [the same two sizes](theme.md#the-scale-of-data). `density="compact"` on `Table` or
`ResourceTable` gives 11px and a header of 28px, for many columns of figures that somebody
compares line by line. The rows keep their height, because their links and buttons are as
large as a finger needs.

A row is at least 44px high and grows with its content. A text of several lines keeps 8px
to the lines above and below it. A button or a field has 2px, so the row does not grow for it.

Theme tokens (override on a table or its scroll area):

| Token                                  | Default                     |
| -------------------------------------- | --------------------------- |
| `--ui-table-background`                | `transparent`               |
| `--ui-table-header-color`              | `--ui-muted`                |
| `--ui-table-row-border`                | `--ui-shade-36`             |
| `--ui-table-hover-background`          | `--ui-shade-32`             |
| `--ui-table-selected-background`       | `--ui-selected`             |
| `--ui-table-selected-hover-background` | `--ui-shade-51`             |
| `--ui-table-font-size`                 | `--ui-data-font-size`       |
| `--ui-table-header-font-size`          | `--ui-data-label-font-size` |
| `--ui-table-title-font-size`           | `1rem`                      |
| `--ui-table-header-height`             | `32px`                      |
| `--ui-table-row-height`                | `44px`                      |
| `--ui-table-row-gap`                   | `--ui-control-inset`        |
| `--ui-table-cell-padding`              | `--ui-space`                |
| `--ui-table-cell-padding-block`        | `2 * --ui-space`            |
| `--ui-table-cell-edge-padding`         | `2 * --ui-space`            |

Storybook **Components/Table** includes plain, selectable, editable, scrolling,
empty and loading examples.

## Buttons that follow a row

Use [`LinkButton variant="table"`](link-button.md) for a row-aware navigation
link with an optional second line. A `TableRow` also applies its states
automatically to `Button` and `ButtonAnchor`:

```tsx
<TableRow selected={selected}>
  <TableCell>
    <Button>Run</Button>
  </TableCell>
  <TableCell>
    <ButtonAnchor href="/workspace">Workspace</ButtonAnchor>
  </TableCell>
</TableRow>
```

Each control starts from its own opaque `--button-background`, or the themed
`--ui-table-button-background` when no background is supplied. Row hover adds a
small brightness increment. Selection adds a separate increment **on top of**
hover; selecting a hovered row never drops the control back to a dimmer hover
level. Direct control hover adds stronger emphasis. Light mode reverses the
direction. These changes share the button background transition, respect reduced
motion, and do not change layout, click handlers or focus behavior.

A `SegmentedControl` inside a `TableRow` applies the row hover and selection
increments to its track. The selection increment also adjusts the active segment
to keep it distinct from the track. Inline controls retain their transparent track.

The deprecated `rowAware` prop supports existing callers. Nested rows reset the
row state, so an outer selection does not select controls in an inner row.
`TableRow` may also be used inside a native `tbody` when an application owns the
rest of its table layout.

Override these tokens on the table, a row or one control:

| Token                              | Purpose                                   |
| ---------------------------------- | ----------------------------------------- |
| `--ui-table-button-background`     | Default control base surface              |
| `--ui-table-button-row-hover-lift` | Brightness added by row hover             |
| `--ui-table-button-selected-lift`  | Additional brightness for selection       |
| `--ui-table-button-hover-lift`     | Direct control hover emphasis             |
| `--ui-table-button-tone-direction` | Theme direction applied to the increments |

Use positive lift magnitudes. The theme direction handles light mode. The table
derives its hover surfaces from the control's `--button-background` and the table
tokens. **Components/Table → Row Aware Buttons** shows the default and custom
base colors.

## A row that can be pressed

`onClick` of a `TableRow` is called for a press on the row, and not for one on a link, a
button or a field in it, so those need no `stopPropagation`. A row has no focus, so give
it a `ResourceLink` or a button that does the same for the keyboard:

```tsx
<TableRow onClick={() => open(booking.id)} style={{ cursor: "pointer" }}>
  <TableCell>
    <ResourceLink plain onClick={() => open(booking.id)}>
      {booking.name}
    </ResourceLink>
  </TableCell>
</TableRow>
```

## Searchable column filters

Place `TableColumnFilter` in a `TableHead`. Keep the selected value in the
application and use it to filter rows or query the server. An empty string
clears the filter. The trigger fills its funnel icon while a value is active.

```tsx
const [owner, setOwner] = useState("");
const visible = rows.filter((row) => !owner || row.ownerId === owner);

<TableHead>
  <TableColumnFilter
    label="Owner"
    value={owner}
    options={owners.map(({ id, name }) => ({ value: id, label: name }))}
    onChange={setOwner}
    historyKey="projects.owners"
  />
</TableHead>;
```

The dialog shows recent choices before typing. Omit `historyKey` to keep
history in memory for the lifetime of the component. Scope persisted keys
to the current user and workspace. Apply and Enter use the highlighted
option or the first enabled match. Escape dismisses without changing the value.

For remote search, pass `search={{ query, onQueryChange, results }}` and supply
recent options in `options`. Reset the query in `onClosed`. The application
owns validation, URL state and data fetching. See [SearchChoice](search-choice.md).

Use `TableFilterButton` with `label`, `active` and `onClick` for a custom
picker. If changing a filter remounts the table, keep a controlled
`TableColumnFilterDialog` outside the table and pass `open`, `onClose` and
the same filter props. This lets the dialog finish closing independently.
