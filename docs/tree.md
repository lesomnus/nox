# Tree

Records that are in other records, such as rooms in buildings or files in folders. Items
open and close, and one can be chosen.

```tsx
<Tree
  aria-label="Places"
  defaultExpanded="all"
  value={place}
  onValueChange={setPlace}
>
  <TreeItem value="hq" title="Headquarters" description="Building">
    <TreeItem value="lobby" title="Lobby" leading={<Icon name="place" />} />
    <TreeItem value="storage" title="Storage" trailing={<Badge>12</Badge>} />
  </TreeItem>
</Tree>
```

`TreeItem` elements are in each other as the records are. A list where each record names
what it is in goes into `items`:

```tsx
<Tree
  aria-label="Places"
  items={places.map((place) => ({
    id: place.id,
    parentId: place.parent,
    title: place.name,
    leading: <Icon name="place" />,
  }))}
/>
```

`id` becomes the `value`, and the rest are the properties of a `TreeItem`. The order of the
records is kept. One without a `parentId`, or whose parent is not in the list, is at the
top. Records that are in each other in a circle are at the top as well, so none is lost.
Make the list once with `useMemo` if it is long.

## Tree

- `value` and `onValueChange` make it a tree to choose from. `null` chooses nothing.
- `defaultExpanded` is what is open at first: a list of values, or `"all"`, which also
  opens what comes later. Without it everything is closed.
- `expanded` with `onExpandedChange(value, expanded)` keeps it in the app instead, such
  as to open everything. The handler also works alone, such as to load what is in an
  item.
- `size="compact"` has lower rows. `--ui-tree-indent` is how far a level is set in, 16px.

It needs an `aria-label` or `aria-labelledby`.

## TreeItem

- `value` tells it apart from all others of the tree.
- `title`, a quieter `description` after it, `leading` before it and `trailing` at the
  end. They are only to look at: a control inside of an item cannot be reached with the
  keyboard. Put actions beside the tree, for the one that is chosen.
- With `href` the row is a link, and `onClick` can give it to a router. Mark the page
  that is open with `aria-current="page"`.
- `aria-label` names the row, such as with the path to it.
- `disabled` cannot be chosen or opened with the keyboard.

A press on the arrow opens the item. A press on the rest of the row chooses it or
follows its link, and opens it where there is neither.

## Keyboard

Tab goes to one item, the chosen one if there is one.

| Key                | What it does                                           |
| ------------------ | ------------------------------------------------------ |
| Up, Down           | The item before or after                               |
| Right              | Opens the item, then goes to the first one in it       |
| Left               | Closes the item, or goes to the one that it is in      |
| Home, End          | The first and the last                                 |
| Enter, Space       | Chooses the item, follows its link, or opens it        |
| Letters and digits | The next item whose title begins with what was written |

Left and Right change sides in a text from right to left.

## Tree or something else

For records without levels use a [`List`](list.md), for records with columns a
[`ResourceTable`](app-layout.md). For the pages of an app use `NavigationPanel`.
