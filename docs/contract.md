# Component contract

What an app can rely on when it takes a commit of Nox, and what may still change. The full list of exports with every property and type is in [`tooling/api/surface.txt`](https://github.com/lesomnus/nox/blob/main/tooling/api/surface.txt) of the repository. In the package, `dist/index.d.ts` leads to the same types. A test fails when the code no longer matches it.

**In short.** You can update the UI of an app against recent commits. The components that Nox had before Studio keep their exports, properties, defaults and styles. The [layout primitives](primitives.md) are new, and their names and properties may change until the first tagged release. Pin a commit either way, because no version has been published yet.

## What is settled

| Import                         | Contents                                                                 | State                                            |
| ------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------ |
| `@lesomnus/nox`                | Components, hooks and providers                                          | Stable, except the names listed below            |
| `@lesomnus/nox/terminal`       | `TerminalWorkbench` and the functions for its layout                     | Stable                                           |
| `@lesomnus/nox/editor`         | `SourceEditor`, `SourceDiff` and their settings. Needs `monaco-editor`   | Stable                                           |
| `@lesomnus/nox/icons`          | Icons by shape                                                           | Stable                                           |
| `@lesomnus/nox/icons/semantic` | The same icons by meaning                                                | Stable                                           |
| `@lesomnus/nox/styles.css`     | Theme tokens, fonts and focus rings. In `dist` also the component styles | Token names are stable                           |
| `@lesomnus/nox/catalog.json`   | What an editor can offer for this version                                | For tools. Has its own version, `catalogVersion` |

“Stable” means that nothing listed under [Breaking changes](#breaking-changes) is planned, and that it is announced if it has to happen. No version has been published yet. `package.json` says 0.1.0, which has no tag and is not a release, so no version number carries this promise.

### What changed since the primitives were added

Existing components kept their exports and properties. The primitives changed no style sheet outside `src/primitives`, and [a browser test](local-development.md#compare-existing-components-with-main) compares the boxes and styles of their stories with `main`.

| Component                                       | New                                                                                           |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `Switch`                                        | Attributes of a button, `ref` and `className`. The type `SwitchProps`                         |
| `SegmentedControl`                              | Attributes of a `div`, `ref`, `className` and `style`                                         |
| `ValueMenu`, `IconValueMenu`, `PrefixValueMenu` | Attributes of the `div` around the button, `ref`, `className`, and `name` for a form          |
| `SplitLayout`                                   | Attributes of a `div`, `ref` and `className`. The pointer events that it handles are left out |
| `ResourceTable`                                 | Attributes of a `section`, `ref`, `className`, and `collapseAt` for a narrow layout           |
| `FormField`                                     | The sizing properties of the primitives, such as `width="fill"`, and `hint` and `error`       |
| `Button`, `ButtonAnchor`                        | `danger`, `iconOnly` and `size`                                                               |
| `Dialog`                                        | `width`                                                                                       |
| `ValueMenu`                                     | `emptyMessage`                                                                                |
| `SearchChoice`                                  | `hint`, `error` and `search.hint`                                                             |
| `DateTime`                                      | `showTime`, `timeZone`, `format` and `locale`                                                 |
| `DescriptionList`, `DescriptionListRoot`        | `collapseAt`, elements as labels, and `mono` for a value                                      |
| `LinkButton`                                    | `variant="text"`, and `plain` for a table                                                     |
| `UIProvider`                                    | `timeZone`, `effects`                                                                         |
| `ScrollArea`                                    | `ref`                                                                                         |

Some things work differently. `Button` has `type="button"` by default, so the button that submits a form has to say `type="submit"`. Form controls and avatars that are directly on the page have an outline, `--ui-form-control-outline` and `--ui-avatar-outline`. And `FormField` now labels an `input`, `textarea`, `select`, `Checkbox` or `ValueMenu` that is its only child: it renders a `label` instead of a `span` and gives the control an `id` if it has none. Before, that took `htmlFor`. Fields with `htmlFor`, and controls with `aria-label` or `aria-labelledby`, are as before.

After the first app was built with it: values and labels in a `DescriptionList` are in the text font, with `mono` for an identifier. A `Skeleton` outside a `SkeletonGroup` draws its wave with CSS instead of WebGL. `DatePicker` and `Calendar` take their language from `UIProvider` if they have no `locale`.

### Provisional

These exports are new. Use them, but expect that a name, a property or a default can still change before the first tag. Such a change is listed in the [changelog](https://github.com/lesomnus/nox/blob/main/CHANGELOG.md), and the type check of the app finds renamed ones.

<!-- provisional -->

- **Containers** — `Box` `BoxElement` `BoxProps` `SurfaceProps` `Stack` `StackProps` `StackLayout` `Grid` `GridProps` `GridLayout` `GridTracks` `GridItem` `GridItemProps` `Container` `ContainerProps`
- **Text and lines** — `Text` `TextProps` `Spacer` `Divider` `DividerProps`
- **Layers and media** — `Layer` `LayerItem` `LayerItemProps` `LayerAnchor` `AspectRatio` `AspectRatioProps` `Image` `ImageProps` `Icon` `IconProps` `IconName`
- **Sizing (Hug, Fill and Fixed)** — `Size` `LayoutItemProps` `SelfAlignment`
- **Responsive rules** — `Below` `BelowRules`
- **Tokens** — `themeTokens` `spacing` `space` `Spacing` `ThemeToken` `ThemeTokenKind` `ColorValue` `RadiusValue` `FontSizeValue`

<!-- provisional -->

These components are as new, with their prop types and the type `Tone`: `Actions` `Alert` `Badge` `BarList` `Breadcrumb` `Breadcrumbs` `CheckboxField` `DangerZone` `DangerZoneRow` `DateField` `DateTimeField` `Disclosure` `EmptyState` `FileField` `FilterBar` `List` `ListItem` `MediaCard` `Meter` `NumberField` `PageHeader` `Pagination` `SettingSection` `Spinner` `Stat` `StatGroup` `SwitchField` `TimeField` `ToastProvider` `Tooltip` `Tree` `TreeItem`. So are the types `QueryState` and `TreeRecord`, `useToast` with its types, and `IconFrame` in `@lesomnus/nox/icons`.

Padding per side (`paddingTop` and the others) belongs to the same group, as part of `BoxProps`. So do `as`, `sticky` and the borders per side, and the sizing properties of `FormField`.

## Rules for components

### Properties

- **Primitives** render one native element. They pass on `ref`, `className`, `style`, `data-*`, `aria-*` and every other attribute of that element.
- **Existing components** do the same where their type includes the attributes of an element. In `surface.txt` these have lines such as `...HTMLAttributes`. An attribute that the component controls itself is left out of the type, such as `role` of `Switch`. A `className` is added to the classes of the component and does not replace them.
- **Some take only their own properties**, among them `ActionMenu`, `Popover`, `EditableValue`, `SettingField`, `SearchChoice`, `ImageViewer`, `SourceEditor` and `TerminalWorkbench`. They ignore other attributes, so put those on an element around them.
- `Checkbox`, `Radio`, `PageSearch`, `ListPage`, `DetailPage` and `CommentActions` have a wrapper. Attributes go to the element inside that they stand for.
- The app owns state. Controls get a value and a callback, and Nox does not fetch or route. It stores two things in `localStorage`: the theme, through `ThemeProvider`, and recent choices, if `SearchChoice` gets a `historyKey`.

### Attributes that Studio uses

| Attribute       | Meaning                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| `data-nox-node` | Studio adds it to a copy of the source while a screen is on its canvas. It is never written to a file              |
| `data-nox-name` | The name somebody gave a layer in Studio. It is in the TSX and reaches the DOM. Nothing reads it when the app runs |

Studio finds what an element rendered by the first one, so every component in its catalog has to pass attributes on to exactly one element. `tooling/catalog/forward.test.tsx` checks that. Do not set `data-nox-node` yourself.

`data-toast` on each message of a [`ToastProvider`](toast.md#tests) has its tone, and is there for the tests of an app.

### Styles

- Import `@lesomnus/nox/styles.css` once, or `@lesomnus/nox/styles-core.css` if the app has [its own fonts](content-security-policy.md#fonts).
- **Restyle with theme tokens.** The custom properties named `--ui-*` in `src/theme/tokens.css` are public. The package has that file, and [Tokens](primitives.md#tokens) lists the values that the primitives use. Set them on `:root`, or on an element for one part of the page. `data-ui-theme="light"` on the root selects the light values, which [ThemeProvider](theme.md) does for you.
- **Restyle one element with `className` or `style`.** A primitive adds one class and one custom property for each property that is set, and nothing for the others. Your class wins if it has the same specificity and its style sheet comes later. `style` always wins.
- **`--nox-*` properties carry values** from a component to its own style sheet. They are not public, and neither are the generated class names. Do not set or select them.
- `data-nox-focus-ring` and `data-nox-focus-group` are public, and [Focus rings](theme.md#focus-rings) describes them.

## Breaking changes

These need an entry under **Changed** or **Removed** in the changelog:

- An export, a property, or an allowed value is removed or renamed.
- A property becomes required, or its type accepts less.
- A callback gets other arguments.
- A default changes.
- A component renders another element, passes attributes to another one, or stops passing `ref`.
- A `--ui-*` token or a name in `themeTokens` is removed or gets another meaning.
- An existing component looks different or has another size without a change in the app.
- The supported version of React goes up.

These are not breaking:

- A new export, optional property or allowed value.
- A type that accepts more.
- Other generated class names, `--nox-*` properties, or elements inside a component.
- A fix that makes a component do what its guide says.

### How this is checked

| Check                                                     | Finds                                                          |
| --------------------------------------------------------- | -------------------------------------------------------------- |
| `npm test`, `tooling/api`                                 | Any change of exports, properties, types and token names       |
| `npm test`, `tooling/catalog`                             | A property that Studio describes differently from the code     |
| `npm run test:browser`, `e2e/existing-components.spec.ts` | An existing component that moved, or changed its size or style |
| `npm run test:package`                                    | An entry point that the packed archive lacks                   |

After an intended change, run `npm run api:update`, review the diff of `surface.txt` and describe it in the changelog. The snapshot has defaults only where a component names them in its parameters. Mention others by hand.

## Deprecation policy

> **Proposal.** The owner has not accepted this yet. It would apply from the first tagged release.

1. **Announce.** Mark the export or property with `@deprecated` and name what replaces it. List it under **Deprecated** in the changelog. It keeps working.
2. **Keep** it for at least one minor version and 30 days, whichever is longer.
3. **Remove** it in a minor version while Nox is below 1.0, and in a major version after that. The changelog shows the code before and after.
4. **Provisional exports** skip these steps until the first tag. After it they are stable, unless their guide says otherwise.
5. **A security fix** may skip them as well, and says so.

## Take a recent commit

[Local development](local-development.md) describes the ways to connect an app: an archive, a linked checkout or a submodule. For work that others need to build, use an archive or a submodule at a fixed commit. After updating, run the type check of the app and read the changelog between the two commits.
