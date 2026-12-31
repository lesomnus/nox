# Tooltip

What a control means, for a pointer that rests on it and for the keyboard.

```tsx
<Tooltip content="Copy the link">
  <Button iconOnly aria-label="Copy the link">
    <CopyIcon />
  </Button>
</Tooltip>
```

- The child is one control that can have the focus. `content` describes it for a screen
  reader while it is shown, so the control still needs a name of its own.
- A pointer shows it after `delay`, 400ms. The keyboard shows it at once. It goes with
  Escape, a press or a scroll.
- `placement` is `"top"` by default. It changes sides where there is no room.
- **A touch does not show it.** Say nothing in it that somebody needs. A name that is cut in
  a narrow place has to be readable somewhere else, such as on the page that opens.

For text that is no control, or content that somebody can press, use a
[`Popover`](popover.md). Nothing around the child is added to the layout, so it stays an item
of its row or grid.
