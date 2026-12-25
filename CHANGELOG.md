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
- `@lesomnus/nox/catalog.json` describes the components for editors such as Nox Studio.
- A list of the public API, `tooling/api/surface.txt`, which a test compares with the code.

### Changed

- `FormField` labels an `input`, `textarea` or `select` that is its only child, without `htmlFor`. It renders a `label` instead of a `span` and gives the control an `id` if it has none. A control with `aria-label` or `aria-labelledby` stays as it was.
- Form controls outside a card have the background `shade-32` instead of `shade-17`, by the token `--ui-form-control-background`. In the dark theme they could hardly be told from the page. It applies to `FormField`, the value controls of `DescriptionList`, and `TagInput`.

Apart from that, the exports, defaults and styles of existing components are the same as before.
