# Stat

A number with its name, and how it changed. By itself it is only the content: put it
into a `Stack` or a `Card` for a surface, or use `variant="tile"`.

```tsx
<Stack padding="lg" radius="lg" background="surface">
  <Stat
    label="Median response"
    value="128"
    unit="min"
    delta="8%"
    direction="up"
    tone="danger"
    description="since last week"
  />
</Stack>
```

- `value` is text or an element that formats a number, such as `CompactNumber`. Without
  one there is a dash. Digits have equal widths, so a value that changes does not jump.
- `direction` draws an arrow, which screen readers hear as "Increase" or "Decrease".
  `tone` says whether that is good or bad. They are separate, because a response time
  that goes up is bad news. The default tone is `neutral`.
- `description` follows the change, or is below the value without one.
- `trailing` is for an icon, a menu or a small chart at the end.
- `pending` shows [placeholders](skeleton.md) in the size of the value and the change. The
  label stays, so give the same `label` and `description` while loading.

## Several of them

```tsx
<StatGroup role="list" aria-label="Overview">
  <Stat role="listitem" variant="tile" label="Items" value="132" />
  <Stat role="listitem" variant="tile" label="Rooms" value="14" />
  <Stat role="listitem" variant="tile" label="Overdue" value="3" />
</StatGroup>
```

`StatGroup` puts as many in a line as fit with `minWidth` (140px), and prefers a number that
fills every line: eight are 8, or 4 and 4, and not 5 and 3. Where no number does, such as
five on a phone, those in the last line share its width. There is no hole at the end, and
the page needs no number of columns for each of its widths.

## A tile that opens something

```tsx
<StatGroup role="list" aria-label="Overview">
  <Stat role="listitem" variant="tile" href="/late" label="Overdue" value="3" />
</StatGroup>
```

With `href` the Stat is one link, and with `onClick` alone one button, so it needs no
icon button beside the number. Its name is the label, and the value describes it. In a
`tile` all of the surface can be pressed. For the router of an app call
`preventDefault` in `onClick` and navigate there. Buttons in `trailing` still work on
their own.

A tile that filters a list stays pressed with `pressed`:

```tsx
<Stat
  variant="tile"
  label="Missing"
  value={missing}
  pressed={filter === "missing"}
  onClick={() => setFilter(filter === "missing" ? "" : "missing")}
/>
```

## Meaning

It renders a `div` with `role="group"` and the name of its label. In a list of figures
give the `Grid` around them `role="list"`, and `role="listitem"` to each surface or to
the `Stat` itself. [A card grid](primitives.md#a-card-grid) is a complete example.
