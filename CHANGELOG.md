# Changelog

Changes to `@lesomnus/nox`, the component library. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). [docs/contract.md](docs/contract.md) says what is stable and what counts as breaking. Nox Studio has its own notes in [docs/releases](docs/releases/studio-v0.1.0.md).

## [Unreleased]

### Added

- **Layout primitives** — `Box`, `Stack`, `Grid`, `GridItem`, `Spacer`, `Text`, `Divider`, `Layer`, `LayerItem`, `Image`, `AspectRatio`, `Icon` and `Container` arrange a screen with properties instead of an app style sheet. They are provisional until the first tagged release. See [Layout primitives](docs/primitives.md).
- **Sizing** — `width` and `height` take `"hug"`, `"fill"` or a fixed size. `grow`, `shrink` and `basis` refine it.
- **Responsive rules** — `below` changes the layout of a `Stack` or a `Grid` by its own width. Children keep their state.
- **Padding** — for all sides, an axis, or one side.
- **Tokens** — `themeTokens`, `spacing` and `space()`, with types such as `Spacing` and `ColorValue`.
- **Parts that apps made by hand** — [`Stat`](docs/stat.md), [`Badge`](docs/badge.md), [`EmptyState`](docs/empty-state.md), [`PageHeader`](docs/page-header.md), [`SwitchField` and `CheckboxField`](docs/control-field.md), [`DangerZone`](docs/danger-zone.md) with `DangerZoneRow`, [`MediaCard`](docs/media-card.md), [`List`](docs/list.md) with `ListItem`, and [`Alert`](docs/alert.md). They are provisional until the first tagged release.
- The tokens `--ui-info-color` and `--ui-warning-color`, which are `info` and `warning` in `themeTokens.color`, and the type `Tone`.
- [`SettingSection`](docs/setting-section.md): the title and text of a group of settings beside a card with its fields, or above it when it is narrow.
- `Switch`, `SegmentedControl`, `ValueMenu`, `IconValueMenu`, `PrefixValueMenu`, `SplitLayout` and `ResourceTable` pass `ref`, `className` and native attributes on to their element.
- `FormField` takes the sizing properties of the primitives. `width="fill"` lets fields share a row.
- The type `SwitchProps`.
- `FormField`: `hint` and `error` show a text below the control and describe it for a screen reader. `error` also marks the control as invalid.
- `Button` and `ButtonAnchor`: `danger` for an action that deletes, and `iconOnly` for a square with one icon.
- **Primitives** — `as` chooses the HTML element of a container, `borderTop`, `borderRight`, `borderBottom` and `borderLeft` draw one side, and `sticky` with `stickyOffset` keeps an element at an edge. The spaces `2xl` (32px), `3xl` (48px) and `4xl` (64px).
- `ValueMenu`, `IconValueMenu` and `PrefixValueMenu`: `name` submits the value with a form.
- `DateTime`: `showTime={false}` shows the date alone.
- `DescriptionList` and `DescriptionListRoot`: `collapseAt` gives one column when the list is narrow.
- `ScrollArea`: `ref`.
- `HamburgerIcon`, its semantic name `MenuIcon`, and the names `menu` and `hamburger` for `Icon`.
- The tokens `--ui-form-control-outline`, `--ui-avatar-outline` and `--ui-shade-150`.
- **Parts that the first app on Nox was missing** — provisional until the first tagged release:
  - [`ToastProvider` and `useToast`](docs/toast.md): messages that go by themselves. They can be pressed while a modal dialog is open, and have `data-toast` for tests.
  - [`Pagination`](docs/pagination.md) and [`Breadcrumbs`](docs/breadcrumbs.md) with `Breadcrumb`.
  - [`NumberField`, `DateField`, `TimeField`, `DateTimeField` and `FileField`](docs/input-fields.md): native inputs with their label, hint and error.
  - [`Tree` and `TreeItem`](docs/tree.md): records in records, which open and close, with links or one to choose.
  - [`Meter` and `BarList`](docs/meter.md): how much there is of an amount, and amounts next to each other.
  - 23 icons for navigation and records, such as `BoxIcon`, `CalendarIcon` and `BellIcon`, with 16 names for their meaning, and `IconFrame` for [icons of an app](docs/primitives.md#your-own-icons).
  - `Stat`: `variant="tile"`, and `href` or `onClick` for the whole of it, and `pressed`. `List`: `pending`, `empty`, `error` and `onRetry`. `Alert`: the tone `neutral`. `SearchChoice`: `hint`, `error` and `search.hint`. `ValueMenu`: `emptyMessage`.
  - `Button` and `ButtonAnchor`: `size="compact"`, 28px high, and `size="large"`, 44px, as high as an input.
  - `Dialog`: `width`.
  - The tokens `--ui-accent-background` and `--ui-accent-color` give `Button variant="solid"` [the color of an app](docs/theme.md#accent). Without them it is neutral as before.
- `@lesomnus/nox/catalog.json` describes the components for editors such as Nox Studio. Version 1.10.0 of it adds Pagination, Breadcrumbs, Breadcrumb, Tree, TreeItem, Meter, BarList, FilterBar, Spinner, NumberField, DateField, TimeField, DateTimeField and FileField, the new icons, and the new properties of Button, Dialog, Stat, List, Alert and ValueMenu, and `plain`, `collapseAt` and the variant `text` of `LinkButton`. Version 1.9.0 adds SettingSection. Version 1.8.0 adds the properties above, the icons and the spaces. Version 1.7.0 adds Badge, Stat, EmptyState, PageHeader, SwitchField, CheckboxField, DangerZone, MediaCard, List and Alert, an arrangement of figures, and calls the arrangement “Badge” “Pill” now. Version 1.6.0 adds `SectionColumn`, `Avatar`, `PageTransition`, the properties `columns`, `collapseAt` and `reverseOnCollapse` of `SectionGroup`, and an arrangement of sections in two columns. Version 1.5.0 adds the handlers of every component with their signatures, the values that an app supplies, and the attributes that code can write. Version 1.4.0 adds `Comment`, `CommentActions`, `CommentReactions`, `ReactionPicker`, `CommentThread`, `CommentDateDivider`, `Mention`, `CommentComposer` and `CommentFormatToolbar`, the category Discussion and an arrangement with that name.
- `@lesomnus/nox/styles-core.css` is the style sheet without the fonts. [Content Security Policy](docs/content-security-policy.md) says what a strict policy has to allow.
- **Guides for apps and coding agents** — [Layout primitives](docs/primitives.md) has page layouts, every property and token value, and sizing rules. The [component index](docs/components.md) lists every component by what you need, and what Nox does not have. `llms.txt` in the package points to them. A test compiles the samples and compares both guides with the exports.
- A list of the public API, `tooling/api/surface.txt`, which a test compares with the code.

From building the first app with Nox:

- `ResourceTable`: `collapseAt` makes list items of the rows in a narrow place, and `narrow` of a column says if it is on the first line, below it or hidden. See [Tables on a phone](docs/app-layout.md#tables-on-a-phone).
- `LinkButton`: `variant="text"` for a link inside a text, a breadcrumb or a value. `plain` leaves out the surface of a table link, also for `ResourceLink`.
- [Effects](docs/effects.md): `effects` of `UIProvider` is `"full"`, `"reduced"` or `"off"` for the whole document. Without it Nox finds out if the processor draws the page, and leaves out the ink, the blur and the opening motion then.
- `ResourceLink` without `href` and with `onClick` is a button, for the name of a row that opens a dialog.
- `DateTime`: `timeZone`, and `format` with `locale` for the date as a language writes it. `UIProvider` has a `timeZone` for the whole app. `CommentDateDivider` takes one as well, and `formatLocalDateTime` and `formatOffsetDateTime` have it as their second argument.
- `DescriptionList` and `FieldLabel` take elements as labels. `mono` shows one value in the monospace font.
- [`FilterBar`](docs/filter-bar.md): filters above a list, in a row or, on a phone, behind one button with their number.
- [`Spinner`](docs/spinner.md): something is on its way, such as at the start of an app.
- `List`, `ResourceTable` and `ResourceTableStatus`: `query` takes what a hook such as `useQuery` returns, in place of `pending`, `error` and `onRetry`.
- `ResourceTable`: `fillHeight={false}` makes it as high as its rows, for [a page that scrolls itself](docs/app-layout.md#a-table-in-a-page-that-scrolls).
- `Tree`: `items` takes a flat list of records with `id` and `parentId`. `Pagination`: `zeroBased`. `NumberField`: `step` takes a text.
- The tokens `--ui-section-description-font-size` and `--ui-table-link-font-size`.
- Every text inside of a component can be replaced through `UIProvider`. New ones in `UIMessage` are "Load more", "Filters", the names of scrollbars, handles, the gauge and the parts of `ColorPicker`, and the texts for a missing date or duration. A dictionary with the type `Record<UIMessage, string>` has to add them. `DurationDisplay` has `units` for its three letters.

From the last look at the first app:

- `ResourceTable`: `sort` and `onSortChange` with `sortable` columns. The header is a button, and in the narrow layout there is one menu for all of them. See [Sorting](docs/app-layout.md#sorting).
- `Table` and `ResourceTable`: `density="compact"` for the small text that they had.
- [`Actions`](docs/actions.md): buttons in one line, with a menu for those that do not fit.
- [`Disclosure`](docs/disclosure.md): more in place, behind a button. [`Tooltip`](docs/tooltip.md): what a control means.
- `ResourceTable`: `align` of a column for the header and the cells, `narrowLabel` for the name before a value in the narrow layout, `narrowEmpty` for what is left out there, and `sortDescendingFirst`.
- `ResourceTable`: `narrow: "details"` for columns that a button in the row shows. See [Many figures](docs/app-layout.md#many-figures).
- `ListItem`: `align="start"` puts what is at the ends in line with the title. `Text`: `wordBreak`.
- [`StatGroup`](docs/stat.md#several-of-them): numbers side by side, without a hole at the end.
- `ActionMenu`: `size` and `variant` of its button. `FilterBar`: `actions`.
- `FormField` labels a `DatePicker` that is its only child, and it looks like an input there.
- The tokens `--ui-data-font-size`, `--ui-data-label-font-size`, `--ui-font-size-xs`, `--ui-table-header-font-size` and `--ui-table-title-font-size`. See [The scale of data](docs/theme.md#the-scale-of-data).
- New in `UIMessage`: "Sort by", "Ascending", "Descending", "More actions", "Show details" and "Hide details".
- Version 1.11.0 of the catalog adds `Actions`, `StatGroup`, `Disclosure` and these properties.

### Changed

- The fonts are files in `dist/fonts`, and no longer inside of `styles.css`. A page with `font-src 'self'` refused them there, and the sheet has half the size now. A build with esbuild needs `--loader:.woff2=file`.
- **Breaking:** `Button` has `type="button"` by default, and so have the components made of it, such as `ConfirmButton` and `BorderTrailButton`. Before, a button without a `type` submitted the form around it. **Migration:** add `type="submit"` to the button that submits. Without one, Enter in a form with several fields does not submit it either.
- Form controls have a 1px outline on every surface, and `Avatar` when it is directly on the page, where their fill was almost the color of what is behind them. Set `--ui-form-control-outline` or `--ui-avatar-outline` to `transparent` for the old look.
- A control with `aria-invalid` has a border in the color of an error, in `FormField`, `Checkbox` and `ValueMenu`.
- `FormField` labels an `input`, `textarea`, `select`, `Checkbox` or `ValueMenu` that is its only child, without `htmlFor`. It renders a `label` instead of a `span` and gives the control an `id` if it has none. A control with `aria-label` or `aria-labelledby` stays as it was.
- `ScrollArea` puts its vertical handle 8px outside the edge and gives the content the full width. Before, the handle was inside and took 14px. The area no longer clips what is outside its viewport, and its viewport and fades follow the corners of the area. Leave room beside it, or set a positive `scrollbarOffset` in a container that clips. See [ScrollArea](docs/scroll-area.md#scrollbar-offset). This also shows in:
  - `CardStack`, `Card` and the resource pages: scrolled content is up to 14px wider. `CardStack` keeps its handle inside.
  - `Table` and `SectionScrollArea`: the handle is 16px further to the right. Their content keeps its size.
  - `NavigationPanel`: the handle stays inside, and the viewport of the body has the round corners of the panel at the top.
- The tokens behind it have other values: `--ui-scroll-area-content-inset` is `0px` instead of `14px`, and `--ui-scroll-area-rail-offset` is `calc(-8px - var(--ui-scroll-area-hit-size) / 2)` instead of `calc(-1 * var(--ui-space))`.

From building the first app with Nox:

- **Breaking:** the text of a `DescriptionList` is in the text font and not in the monospace font. Most values are words, and in a language such as Korean the two fonts mixed within a word. **Migration:** set `mono: true` on a row with an identifier or code, or `mono` on `DescriptionListDetails`. `IdentifierValue` has its own font.
- **Breaking:** a `Skeleton` outside a `SkeletonGroup` draws its wave with CSS and not with `InkSparkle`. Each one opened a WebGL context: a page with 40 of them needed seconds to be ready, and a browser gives up on contexts after about 16. The wave looks the same but for its fine sparkles, which `--ui-skeleton-highlight` colored. **Migration:** none for most. Set `sparkleOptions={{}}` for the old drawing of one placeholder.
- Without a graphics card, such as in a virtual machine or a test runner, Nox looks plainer: menus and dialogs are even surfaces and open at once. **Migration:** none. Set `effects="full"` on `UIProvider` for the old look on every machine.
- One WebGL context draws all ink of a document, where each press opened one. The canvas of an `InkSparkle` is a 2D canvas now, so code that asked it for its WebGL context gets none. The context is made when the page is idle, because it takes up to 400ms with a graphics card. A press before that has no ink.
- The `error` of a `ResourceTable` is an `Alert` with "Retry" in it. It was small grey text.
- A link in a table (`ResourceLink`, `LinkButton variant="table"`) has no ink, is as large as the text of its cell and not 16px, and has its arrow inside of the cell. A name that is cut has a tooltip. **Migration:** none. `effect="sparkle"` brings the ink back, and `--ui-table-link-font-size` sets the size.
- `onClick` of a `TableRow` is not called for a press on a link, a button or a field in the row. A handler that called `stopPropagation` for that no longer needs it.
- A `Button` without a variant has a thin border in the actions of `PageHeader`, `EmptyState` and `Alert` and in the footer of `Dialog` and `Card`. It looked like a text there. **Migration:** none.
- `FormField` has no 2px below its control, so a button beside it at `align="end"` is in line with it, and a `select` is as high as an input. Rows of fields are 2px closer.
- `ResourceTable` in a `ListPage` is as high as its rows, up to the height of the page. It always filled the page. What follows it has a gap around it.
- `empty` of a `ResourceTable` is not shown while the table has children.
- `EmptyState size="compact"` has a quiet title and not a bold one, and the description of a `SettingSection` is 13px and not 16px.
- Horizontal `Tabs` stay in one line and scroll sideways. They wrapped into a second line.
- The fades of a `ScrollArea` stretch while it scrolls only with full effects.
- `DatePicker` and `Calendar` use the `locale` of `UIProvider` when they have none, and "today" is the day in its `timeZone`. They used `en-US` and the zone of the browser.

From the last look at the first app:

- **Breaking:** the text of a table is 13px and its header 12px and 32px high. They were 11px and 28px. The values of a `DescriptionList` are 13px, the labels of fields and lists 12px and not 10px, a hint 12px, and the label of a `Stat` 13px and not that of the page. **Migration:** `density="compact"` on a table with many columns, or `--ui-table-font-size`, `--ui-data-font-size` and `--ui-data-label-font-size`. Give a column with a long identifier about a fifth more `width`.
- **Breaking:** the narrow layout of a `ResourceTable` has a line for the title, and the rest is below the title and in line with it, with dots between. The names of the columns are not shown. The title is 16px and the rest 13px. What follows the title is as wide as its content, and not as its column. **Migration:** take out sizes that an app set for the narrow layout, and use `sortable` for a control that was in a header.
- **Breaking:** the button of an `ActionMenu` is as high as the buttons beside it. It was 24px. **Migration:** `variant="toolbar"` for the old one. An `iconOnly` Button grows with the text around it as well: 36px in a text of 16px, and not 32px.
- **Breaking:** a `Section` directly in a `Grid` is as high as its content. **Migration:** `align="stretch"` on the Grid for equal heights.
- Menus fill the width of the window up to 480px, a phone, and not up to 850px. Wider ones have them beside their button. **Migration:** none.
- Korean text breaks between words and not within one, in the whole document. That is where `lang` is `ko`, or the `locale` of `UIProvider`. **Migration:** `word-break: normal` on an element for the old way, or `wordBreak="normal"` on a `Text`.
- `ResourceTable`: in the narrow layout a cell with only a dash is left out, a link below the title has no arrow, and a link that is the title has two lines before it is cut. One sortable column is one button there, and several have a menu of Nox. **Migration:** none, but a test that used the native `select` has to press the menu.
- **Breaking:** a cell of a `Table` has 8px above and below its text, which was 2px, so a row of two lines grows. A row of one line, and one with a button, is as high as before. `--ui-table-cell-padding-block` is 8px. A `ResourceLink` or `LinkButton variant="table"` with other content in its cell is as high as its text and not as the row. **Migration:** none, or the token for the old padding.
- `ListItem`: 8px between its `actions`, which was 4px, and more room above and below them with `align="start"`. **Migration:** none.
- `Form`, `Popover` and the second line of a `ResourceLink` or `LinkButton` use the text font and not the monospace font. **Migration:** `Text variant="mono"` around an identifier.

### Fixed

From the last look at the first app:

- `FilterBar` counts the padding of a field into its width, so four filters stay in one row at 1280px.
- `danger` of an item in an `ActionMenu` has the color of danger, also for one that `Actions` moved into its menu. It looked like the others.
- `ActionMenu` does not cover the buttons beside its own.
- A `select` in a `FormField` is exactly as high as an input, also in a `Dialog`.
- The `actions` of a `PageHeader` are in line with each other when their heights differ.
- `ResourceTable`: any number of columns can be secondary or hidden. It was the first 16.
- `ResourceTable`: no dot at the end of a line of values in the narrow layout. The button that shows the details of a row says which row it is to a screen reader. The sort buttons of the hidden headers no longer take the focus there.
- A `Text` with a Korean word that is wider than its box can be as narrow as the box in a flex row or a grid.

From building the first app with Nox:

- `ScrollArea` draws nothing after a scroll has ended. It went on for about 25 frames, each with a layout of the page.
- `NumberField` in a `Card` or a `Dialog` has round corners.
- `ResourceTable`: a change of all rows takes about a third less time. A button no longer has a size observer, and the arrow of a table link, the marks of `Checkbox` and a `Badge` with only a word have fewer elements.
- Opening a `Dialog` without a graphics card costs a tenth of the processor time that it did, and a press almost nothing. Ink no longer goes on behind a modal dialog, where its blur was drawn again for each frame.
- `ScrollArea` lays out a long page once when it appears. The fade at its end changed its height for 180ms, and the page was laid out for each frame.
- `Dialog` and `Drawer` give the focus and the keys back to the page when they start to close, and not after the motion. A key pressed in between was lost. They still cover the page for the pointer until they are gone.
- A link or a button in the `description`, `metadata`, `trailing` or `leading` of a `ListItem`, or in the text of a `MediaCard`, works when the row or the card is a link itself. The row took its press.
- Escape on a closed `ValueMenu` closes the `Dialog` around it. The menu took the key for itself.
- The icon of an `Alert` with a button is in line with its text.
- `LinkButton` without a label has its arrow in the middle.
- The guides no longer put a `style` attribute on `body`, which a strict policy refuses.

- A disabled `input`, `textarea` or `select` in a `FormField` is muted. The rule for it had no effect.
- `Badge` directly in a `Stack` or a `Grid` is as wide as its word. It was as wide as the container.
- `ActionMenu` shows the handle of a long list. It was cut off at every width. In a window that is narrower than 850px, the handle of `ValueMenu` is inside the menu as well, where it was beyond the edge of the window.
- The field for a custom value in `SettingSlider` shows that it has the focus.
- `FormField`: `minWidth` works, and `width`, `height` and the other sizes include the padding. `width={200}` is 200px and not 220px.
- `ValueMenu` in a `FormField` outside `Form` is as high as an input. It was 3px higher.
- `ScrollArea` keeps a fixed `height` in `style` when it is in a column, such as a Stack.
- `Section` keeps its heading and rows together at the top when something stretches it.
- `Progress` keeps its height in a grid cell or a row that is taller.
- A disabled `FileChip` is muted. Its color was a token that did not exist.
- `ActionMenu`: an arrow key pressed while the menu still opens no longer leaves its rows 2px to the left.
