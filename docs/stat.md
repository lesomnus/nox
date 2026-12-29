# Stat

A number with its name, and how it changed. It is only the content: put it into a
`Stack` or a `Card` for a surface.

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

It renders a `div` with `role="group"` and the name of its label. In a list of figures
give the `Grid` around them `role="list"`, and `role="listitem"` to each surface or to
the `Stat` itself. [A card grid](primitives.md#a-card-grid) is a complete example.
