# Changelog

Changes to `@lesomnus/nox`, the component library. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). [docs/contract.md](docs/contract.md) says what is stable and what counts as breaking. Nox Studio has its own notes in [docs/releases](docs/releases/studio-v0.1.0.md).

## [Unreleased]

### Added

- **Layout primitives** — `Box`, `Stack`, `Grid`, `GridItem`, `Spacer`, `Text`, `Divider`, `Layer`, `LayerItem`, `Image`, `AspectRatio`, `Icon` and `Container` arrange a screen with properties instead of an app style sheet. They are provisional until the first tagged release. See [Layout primitives](docs/primitives.md).
- **Sizing** — `width` and `height` take `"hug"`, `"fill"` or a fixed size. `grow`, `shrink` and `basis` refine it.
- **Responsive rules** — `below` changes the layout of a `Stack` or a `Grid` by its own width. Children keep their state.
- **Padding** — for all sides, an axis, or one side.
- **Tokens** — `themeTokens`, `spacing` and `space()`, with types such as `Spacing` and `ColorValue`.
- `Switch`, `SegmentedControl`, `ValueMenu`, `IconValueMenu`, `PrefixValueMenu`, `SplitLayout` and `ResourceTable` pass `ref`, `className` and native attributes on to their element.
- `FormField` takes the sizing properties of the primitives. `width="fill"` lets fields share a row.
- The type `SwitchProps`.
- `@lesomnus/nox/catalog.json` describes the components for editors such as Nox Studio. Version 1.6.0 of it adds `SectionColumn`, `Avatar`, `PageTransition`, the properties `columns`, `collapseAt` and `reverseOnCollapse` of `SectionGroup`, and an arrangement of sections in two columns. Version 1.5.0 adds the handlers of every component with their signatures, the values that an app supplies, and the attributes that code can write. Version 1.4.0 adds `Comment`, `CommentActions`, `CommentReactions`, `ReactionPicker`, `CommentThread`, `CommentDateDivider`, `Mention`, `CommentComposer` and `CommentFormatToolbar`, the category Discussion and an arrangement with that name.
- A list of the public API, `tooling/api/surface.txt`, which a test compares with the code.

### Changed

- `FormField` labels an `input`, `textarea` or `select` that is its only child, without `htmlFor`. It renders a `label` instead of a `span` and gives the control an `id` if it has none. A control with `aria-label` or `aria-labelledby` stays as it was.

The exports, defaults and styles of existing components are the same as before.
