# Actions

Buttons in one line. Those without room go into a menu behind "…" at the end.

```tsx
<PageHeader
  title="NB-052"
  actions={
    <Actions
      items={[
        { label: "Move", variant: "solid", onClick: move },
        { label: "Edit", onClick: edit },
        { label: "Print a label", href: "/labels/NB-052" },
        { label: "Delete", danger: true, onClick: remove },
      ]}
    />
  }
/>
```

- `items` are in the order of their importance. The last ones go into the menu first, and
  come back when there is room.
- `variant: "solid"` is the main action. It always stays. The others have an outline.
- `menu: true` keeps an action in the menu at every width.
- `href` makes a link. `onClick` is called for it as well, also from the menu.
- `size` is the height of all of them, the button of the menu included.
- `menuLabel` is the name of the menu, "More actions" by default. Name what it is about when
  there are several on a page.

It is as wide as all buttons need, and no wider than its place. It works in a
[PageHeader](page-header.md), a Section and a Stack alike. Before the script runs, all
buttons are shown.

The items are data and not elements, because an item in a menu is another element than a
button. For a menu alone use [`ActionMenu`](menu-surface.md). It is as high as a button of
the same `size`, and `variant="toolbar"` is its low form for a bar with icons.
