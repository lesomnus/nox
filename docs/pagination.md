# Pagination

Goes from one page of a list to another. The app reads the page and keeps its number.

```tsx
<Pagination page={page} pages={24} onPageChange={setPage} />
<Pagination page={page} pages={24} onPageChange={setPage} numbers />
<Pagination page={page} hasNext={next !== ""} onPageChange={setPage} />
```

- **`page` counts from 1.** With `zeroBased`, `page` and `onPageChange` count from 0, for
  a server or an address that does. The texts say "Page 1" either way.
- Without `numbers` there are two buttons and "2 / 24" between them. With it there is a
  button for the pages near this one, the first and the last. There are always seven
  places, so the arrows do not move under the pointer.
- With a cursor from a server nobody knows how many pages there are. Leave `pages` out
  and give `hasNext`.
- With one page there is nothing to see, so an app needs no condition around it.
- `previousLabel` and `nextLabel` replace the texts of one. "Previous", "Next",
  "Page {page}" and "Page {page} of {count}" go through `translate` of the
  `UIProvider`, and its `locale` writes the numbers.
- `disabled` blocks all buttons, such as while a page is on its way.

It renders a `nav` with the name "Pages". Give each its own `aria-label` if there are
several. A button that leads nowhere has `aria-disabled` and keeps the focus.

## Pagination or "Load more"

`onMore` of [`ResourceTable`](resource-components.md) reads the next rows when somebody
scrolls to the end, and keeps the ones before. They exclude each other:

| Use                       | For                                                                                          |
| ------------------------- | -------------------------------------------------------------------------------------------- |
| `Pagination`              | Records that somebody comes back to, a page in the address, a known number, actions per page |
| `onMore` of ResourceTable | A feed or a log that is read from the top, where nobody asks for "page 7"                    |

Put `Pagination` below the table, as the last child of `ListPage`, and give the table
no `onMore`.
