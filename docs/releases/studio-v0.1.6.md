# Nox Studio 0.1.6

What came after `studio-v0.1.5`, up to `studio-v0.1.6`. Almost all of it is in the component library that the release carries as `nox.tgz`, and came from the first app that moved all of its pages to Nox. [CHANGELOG.md](https://github.com/lesomnus/nox/blob/studio-v0.1.6/CHANGELOG.md) has every change, with how to move for the four that break.

## Changed in the library

- **One scale for data** — A value is 13px, and what names it is 12px: table cells and headers, `DescriptionList`, the label and hint of a field, the label of a `Stat`. Tables were 11px. `density="compact"` keeps the old table. **Breaking.**
- **Rows of a narrow table** — A `ResourceTable` that collapses has a title, a line below it that starts where the title starts, and badges and actions at the end. `narrowLabel` puts the name of a column before its value, and empty values are left out. **Breaking.**
- **Sorting** — `sortable` columns with `sort` and `onSortChange`. In the narrow layout it is one button, or a menu if several columns sort.
- **`align`** of a column, for its header and cells, with digits of equal width at the end.
- **Rows of two lines** grow and keep 8px above and below. **Breaking** for `--ui-table-cell-padding-block`.
- **The button of `ActionMenu`** is as high as the buttons next to it, and menus fill the window only up to 480px. **Breaking.**
- **Korean** breaks between words where `lang="ko"` or the locale of the provider says so. `Text` has `wordBreak`.
- **A dangerous item of a menu** has the colour of danger.
- A `Section` directly in a `Grid` is as high as its content. **Breaking.**

## Added to the library

- `Actions`, which moves the buttons that do not fit into a menu; `StatGroup`, which leaves no hole; `Disclosure`; `Tooltip`.
- `FilterBar` takes `actions` beside its button, and `DatePicker` is labelled by a `FormField` as other fields are.
- `ListItem` takes `align="start"`.

## Studio

- Insert has Actions, Stat group and Disclosure.

## Tests of an app

- A name that `narrowLabel` adds is not in the text of the cell. Find such a row by its role and name, not by its text.
