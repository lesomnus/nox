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
- `@lesomnus/nox/catalog.json` describes the components for editors such as Nox Studio. Version 1.10.0 of it adds Pagination, Breadcrumbs, Breadcrumb, Tree, TreeItem, Meter, BarList, NumberField, DateField, TimeField, DateTimeField and FileField, the new icons, and the new properties of Button, Dialog, Stat, List, Alert and ValueMenu. Version 1.9.0 adds SettingSection. Version 1.8.0 adds the properties above, the icons and the spaces. Version 1.7.0 adds Badge, Stat, EmptyState, PageHeader, SwitchField, CheckboxField, DangerZone, MediaCard, List and Alert, an arrangement of figures, and calls the arrangement “Badge” “Pill” now. Version 1.6.0 adds `SectionColumn`, `Avatar`, `PageTransition`, the properties `columns`, `collapseAt` and `reverseOnCollapse` of `SectionGroup`, and an arrangement of sections in two columns. Version 1.5.0 adds the handlers of every component with their signatures, the values that an app supplies, and the attributes that code can write. Version 1.4.0 adds `Comment`, `CommentActions`, `CommentReactions`, `ReactionPicker`, `CommentThread`, `CommentDateDivider`, `Mention`, `CommentComposer` and `CommentFormatToolbar`, the category Discussion and an arrangement with that name.
- `@lesomnus/nox/styles-core.css` is the style sheet without the fonts. [Content Security Policy](docs/content-security-policy.md) says what a strict policy has to allow.
- **Guides for apps and coding agents** — [Layout primitives](docs/primitives.md) has page layouts, every property and token value, and sizing rules. The [component index](docs/components.md) lists every component by what you need, and what Nox does not have. `llms.txt` in the package points to them. A test compiles the samples and compares both guides with the exports.
- A list of the public API, `tooling/api/surface.txt`, which a test compares with the code.

### Changed

- The fonts are files in `dist/fonts`, and no longer inside of `styles.css`. A page with `font-src 'self'` refused them there, and the sheet has half the size now. A build with esbuild needs `--loader:.woff2=file`.
- **Breaking:** `Button` has `type="button"` by default, and so have the components made of it, such as `ConfirmButton` and `BorderTrailButton`. Before, a button without a `type` submitted the form around it. **Migration:** add `type="submit"` to the button that submits. Without one, Enter in a form with several fields does not submit it either.
- Form controls and `Avatar` have a 1px outline when they are directly on the page, where their fill was almost the color of the page. Inside a Card, MediaCard, Section, DangerZone, Dialog, menu or a container with `background="surface"` or `"raised"` they look as before. Set `--ui-form-control-outline` or `--ui-avatar-outline` to `transparent` for the old look.
- A control with `aria-invalid` has a border in the color of an error, in `FormField`, `Checkbox` and `ValueMenu`.
- `FormField` labels an `input`, `textarea`, `select`, `Checkbox` or `ValueMenu` that is its only child, without `htmlFor`. It renders a `label` instead of a `span` and gives the control an `id` if it has none. A control with `aria-label` or `aria-labelledby` stays as it was.
- `ScrollArea` puts its vertical handle 8px outside the edge and gives the content the full width. Before, the handle was inside and took 14px. The area no longer clips what is outside its viewport, and its viewport and fades follow the corners of the area. Leave room beside it, or set a positive `scrollbarOffset` in a container that clips. See [ScrollArea](docs/scroll-area.md#scrollbar-offset). This also shows in:
  - `CardStack`, `Card` and the resource pages: scrolled content is up to 14px wider. `CardStack` keeps its handle inside.
  - `Table` and `SectionScrollArea`: the handle is 16px further to the right. Their content keeps its size.
  - `NavigationPanel`: the handle stays inside, and the viewport of the body has the round corners of the panel at the top.
- The tokens behind it have other values: `--ui-scroll-area-content-inset` is `0px` instead of `14px`, and `--ui-scroll-area-rail-offset` is `calc(-8px - var(--ui-scroll-area-hit-size) / 2)` instead of `calc(-1 * var(--ui-space))`.

### Fixed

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
