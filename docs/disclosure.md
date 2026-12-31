# Disclosure

More in place, behind a button.

```tsx
<Disclosure
  summary="What is registered, counted by its state."
  label="Details"
  openLabel="Less"
>
  <Text variant="caption">Items that were thrown away are not counted.</Text>
</Disclosure>
```

- `summary` is always there, with the button after it. Without one there is only the button.
- `label` and `openLabel` are the text of the button, "Show details" and "Hide details" by
  default. The arrow and `aria-expanded` say which of the two it is.
- It keeps its own state. `defaultOpen` starts it open. `open` with `onOpenChange` gives the
  state to the app.
- What is hidden stays in the document, so a field in it keeps its value and a form sends
  it. Do not hide an error in it.

A screen reader hears the summary with the button, so several with the same `label` can be
told apart. For the rows of a table on a phone use
[`narrow: "details"`](app-layout.md#many-figures), and for records in records a
[`Tree`](tree.md).
