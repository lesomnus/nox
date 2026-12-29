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
- `Switch`, `SegmentedControl`, `ValueMenu`, `IconValueMenu`, `PrefixValueMenu`, `SplitLayout` and `ResourceTable` pass `ref`, `className` and native attributes on to their element.
- `FormField` takes the sizing properties of the primitives. `width="fill"` lets fields share a row.
- The type `SwitchProps`.
- `@lesomnus/nox/catalog.json` describes the components for editors such as Nox Studio. Version 1.7.0 of it adds the parts above and an arrangement of figures, and calls the arrangement “Badge” “Pill” now. Version 1.6.0 adds `SectionColumn`, `Avatar`, `PageTransition`, the properties `columns`, `collapseAt` and `reverseOnCollapse` of `SectionGroup`, and an arrangement of sections in two columns. Version 1.5.0 adds the handlers of every component with their signatures, the values that an app supplies, and the attributes that code can write. Version 1.4.0 adds `Comment`, `CommentActions`, `CommentReactions`, `ReactionPicker`, `CommentThread`, `CommentDateDivider`, `Mention`, `CommentComposer` and `CommentFormatToolbar`, the category Discussion and an arrangement with that name.
- **Guides for apps and coding agents** — [Layout primitives](docs/primitives.md) has page layouts, every property and token value, and sizing rules. The [component index](docs/components.md) lists every component by what you need, and what Nox does not have. `llms.txt` in the package points to them. A test compiles the samples and compares both guides with the exports.
- A list of the public API, `tooling/api/surface.txt`, which a test compares with the code.

### Changed

- `FormField` labels an `input`, `textarea` or `select` that is its only child, without `htmlFor`. It renders a `label` instead of a `span` and gives the control an `id` if it has none. A control with `aria-label` or `aria-labelledby` stays as it was.
- `ScrollArea` puts its vertical handle 8px outside the edge and gives the content the full width. Before, the handle was inside and took 14px. The area no longer clips what is outside its viewport, and its viewport and fades follow the corners of the area. Leave room beside it, or set a positive `scrollbarOffset` in a container that clips. See [ScrollArea](docs/scroll-area.md#scrollbar-offset). This also shows in:
  - `CardStack`, `Card` and the resource pages: scrolled content is up to 14px wider. `CardStack` keeps its handle inside.
  - `Table` and `SectionScrollArea`: the handle is 16px further to the right. Their content keeps its size.
  - `NavigationPanel`: the handle stays inside, and the viewport of the body has the round corners of the panel at the top.
- The tokens behind it have other values: `--ui-scroll-area-content-inset` is `0px` instead of `14px`, and `--ui-scroll-area-rail-offset` is `calc(-8px - var(--ui-scroll-area-hit-size) / 2)` instead of `calc(-1 * var(--ui-space))`.

The layout primitives changed no exports, defaults or styles of existing components.
