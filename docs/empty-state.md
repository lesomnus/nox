# EmptyState

What a page, a list or a panel shows when it has nothing to show.

```tsx
<EmptyState
  icon={<Icon name="search" size={28} />}
  title="No members found"
  titleAs="h2"
  description="Try another name, or remove the filters."
  actions={
    <Button type="button" variant="outline" onClick={clear}>
      Clear filters
    </Button>
  }
/>
```

- Only `title` is required. `titleAs` is its level in the outline of the page, `h3` by
  default. Use `"p"` where a heading is too much, such as in a table.
- `icon` can be a larger picture. It is decorative.
- `size="compact"` is for a card, a panel or a table. Its title is quiet text and not bold.

It fills the width, centers its content and has no surface. Say what belongs here and
how to get it, not only that it is empty. If a search or a filter leads to it while the
page is open, put `role="status"` on it, so that screen readers say it.

`empty` of [`ResourceTable`](app-layout.md) takes any element. For the look of this one
write `empty={<EmptyState size="compact" titleAs="p" title="No projects" />}`. For
something that failed use [`Alert`](alert.md) or
[`ActionError`](handler-failures.md).
