# List

Rows about records that need no columns. For columns use a [table](table.md).

```tsx
<List aria-label="Members" dividers>
  {members.map((member) => (
    <ListItem
      key={member.id}
      href={`/members/${member.id}`}
      leading={<Avatar name={member.name} aria-hidden />}
      title={member.name}
      description={member.email}
      trailing={<Badge tone="success">Active</Badge>}
      actions={
        <Button type="button" aria-label={`Edit ${member.name}`}>
          <Icon name="edit" />
        </Button>
      }
    />
  ))}
</List>
```

A row has a `title`, a `description` below it, something `leading`, and at its end
`metadata`, `trailing` and `actions`. The end goes below the text when the row is
narrow, and the actions stay beside it.

- **A row that opens something**: `href` makes the whole row a link and `onClick` without
  it a button, with the name of the title. Buttons in `actions` still work on their own.
  For the router of an app call `preventDefault` in `onClick` and navigate there.
  `aria-current="page"` marks the open one.
- **Links and buttons in a row**: put them into `actions`. One in `description`,
  `metadata`, `trailing` or `leading` works on its own as well, and the rest of the row
  still opens it. The `title` has none, because a link cannot be inside of a link.
- **Long text** ends with an ellipsis, and the full text is in the tooltip of the
  browser. `truncate={false}` wraps it instead.
- `align="start"` puts `leading` and `actions` in line with the title and not at the middle,
  for rows that are several lines high.
- `size="compact"` makes rows lower and `dividers` puts lines between them. The list has
  no surface: put it into a `Section` or a `Stack` with a background.

It renders `ul` and `li`. Tab goes through the links and buttons, as in any list.

## Loading, empty and failed

The list says these itself, so a page needs no condition around it:

```tsx
<List
  dividers
  pending={bookings.data === undefined}
  empty="No bookings this week"
  error={bookings.error}
  onRetry={bookings.reload}
>
  {bookings.data?.map((booking) => (
    <ListItem key={booking.id} title={booking.name} />
  ))}
</List>
```

- `pending` shows three placeholders while there are no rows. Rows that are there stay
  while they are read again.
- `empty` is for a list without rows. A text looks like a compact
  [`EmptyState`](empty-state.md), and an element such as an `EmptyState` with a button is
  shown as it is.
- `error` comes before `empty` and looks like an [`Alert`](alert.md), after the rows that
  are there. `onRetry` adds a button.

`query` does the same with one property, for what a hook such as `useQuery` returns:

```tsx
<List query={bookings} empty="No bookings this week">
  {bookings.data?.map((booking) => (
    <ListItem key={booking.id} title={booking.name} />
  ))}
</List>
```

It reads `{ data, error, refetch }`: without `data` and without `error` the list is
`pending`, an `Error` shows its message, and `refetch` is behind "Retry". `pending`,
`error` and `onRetry` win where they are given. `ResourceTable` takes `query` as well.

It counts the children, so map the records in the list itself and not in a component of
your own that may return nothing.

## Choose from a list

```tsx
<List aria-label="Plan" selection="single" value={plan} onValueChange={setPlan}>
  <ListItem value="free" title="Free" />
  <ListItem value="team" title="Team" />
</List>
```

With `selection` the list is a `listbox`. `value` is a string or `null` for `"single"`,
and an array for `"multiple"`. Every row needs its own `value`. A row cannot have a link
or `actions` then, because an option has no controls inside.

Tab reaches one row. The arrows, Home, End and the first letters move the focus, and
Space or Enter choose. Moving alone chooses nothing.

For a few short options in a form use `Radio`, `SegmentedControl` or a
[menu](menu-surface.md). For many with a search use
[`SearchChoice`](search-choice.md).
