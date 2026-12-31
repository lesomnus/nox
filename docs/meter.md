# Meter and BarList

`Meter` is how much there is of a known amount:

```tsx
<Meter
  label="Seats"
  value={23}
  max={25}
  valueText="23 of 25"
  tone="warning"
  description="Two more people can join."
/>
```

`BarList` puts amounts of the same kind next to each other, for a small report:

```tsx
<BarList
  aria-label="Assets by type"
  items={types.map((type) => ({
    key: type.id,
    label: type.name,
    value: type.count,
    href: `/assets?type=${type.id}`,
  }))}
/>
```

- `max` is a full bar: 100 for a Meter, and the greatest value for a BarList.
- `valueText` replaces the number. Without it the `locale` of the `UIProvider` writes it.
- `tone` says whether a value is good or bad. The words have to say it as well.
- With `href` or `onClick` a whole row of a BarList is a link or a button.
- The order is that of `items`. Sort them by value, unless the names have an order.
- `--ui-meter-bar-height` and `--ui-meter-rail-color` change the look.

## Meter or Progress

[`Progress`](progress.md) is for something that is on its way and will be done, such as an
upload. A Meter is a state, such as a full disk, and a screen reader says so
(`role="meter"`). For amounts over time use a chart, and for days an `ActivityHeatmap`.
