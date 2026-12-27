# Layout primitives

Arrange a screen with props instead of an application stylesheet. Import the
stylesheet once. Every primitive renders one native element, forwards its ref
and native props, and accepts `className` and `style` overrides.

```tsx
import "@lesomnus/nox/styles.css";
import { Stack, Text, Button, Grid, FormField } from "@lesomnus/nox";

export default function Profile({ onSave }) {
  return (
    <Stack maxWidth={720} padding="lg" gap="md">
      <Stack direction="row" align="center" gap="sm">
        <Text as="h2" variant="heading" width="fill" truncate>
          Profile
        </Text>
        <Button type="button" onClick={onSave}>
          Save
        </Button>
      </Stack>
      <Grid columns={2} below={{ width: 480, columns: 1 }} gap="md">
        <FormField label="Name" htmlFor="name">
          <input id="name" />
        </FormField>
        <FormField label="Locale" htmlFor="locale">
          <input id="locale" />
        </FormField>
      </Grid>
    </Stack>
  );
}
```

Storybook has a group for each primitive under **Primitives** and complete
screens under **Screens / Examples**.

## Components

| Component     | Own props                                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------- |
| `Box`         | Shared sizing and surface props                                                                   |
| `Stack`       | `direction` `gap` `rowGap` `columnGap` `align` `justify` `wrap` `below`, and Box props            |
| `Grid`        | `columns` `rows` `gap` `rowGap` `columnGap` `align` `justify` `below`, and Box props              |
| `GridItem`    | `span` `rowSpan` `column` `row`, and Box props                                                    |
| `Spacer`      | Native props                                                                                      |
| `Divider`     | `vertical` `decorative` `color`                                                                   |
| `Text`        | `as` `variant` `color` `size` `weight` `font` `align` `wrap` `truncate` `lines`, and sizing props |
| `Layer`       | Box props                                                                                         |
| `LayerItem`   | `anchor` `x` `y`, and Box props                                                                   |
| `AspectRatio` | `ratio`, and Box props                                                                            |
| `Image`       | `alt` `fit` `position` `ratio` `radius` `placeholder`, sizing props and native image attributes   |
| `Icon`        | `name` `size` `color` `label`                                                                     |
| `Container`   | `maxWidth` `gutter`, and Box props                                                                |

### Surface props

`padding`, `paddingX`, `paddingY`, `paddingTop`, `paddingRight`, `paddingBottom`,
`paddingLeft`, `radius`, `background`, `border`, `color` and `overflow` are
available on every component with Box props. An axis overrides `padding`, and a
side overrides both. A color token as `border` draws a 1px line. There is no
margin: `gap` of the container puts space between elements.

## Sizing

Each axis has one of three behaviors. `width` and `height` also accept any CSS
size as a string.

| Behavior | Prop                            | Result                                            |
| -------- | ------------------------------- | ------------------------------------------------- |
| Hug      | `width="hug"`                   | Follows the content, up to the available space    |
| Fill     | `width="fill"`, with `grow={n}` | Takes the free space, shared with siblings by `n` |
| Fixed    | `width={320}`                   | Stays at 320px, even when siblings need space     |

- `minWidth`, `maxWidth`, `minHeight` and `maxHeight` always limit the result.
- `grow`, `shrink` and `basis` refine one child along the parent's direction.
- `alignSelf` overrides the parent's alignment for one child. `justifySelf` does
  the same inside a Grid.
- Put these props on the child itself. A wrapper is only needed for a component
  without them, such as Button.
- Without a width a child follows its parent: it stretches in a column and hugs
  its content in a row.

Fill siblings divide the space that is left after padding. Use
`<Grid columns={["1fr", "2fr"]}>` when the outer widths must be exactly 1:2.

### Expanded and Flexible

Both make room for a fixed neighbor when a name is long. They differ when the
name is short.

```tsx
<Stack direction="row" gap="sm">
  <Text width="fill" truncate>{name}</Text>
  <Box width={96}>{button}</Box>
</Stack>

<Stack direction="row" gap="sm">
  <Text truncate>{name}</Text>
  <Box width={96}>{button}</Box>
</Stack>
```

| Name                       | Expanded, `width="fill"`       | Flexible, `shrink={1} minWidth={0}` |
| -------------------------- | ------------------------------ | ----------------------------------- |
| Lin                        | Button at the end of the row   | Button right after the name         |
| A name longer than the row | Name truncated, button at 96px | Name truncated, button at 96px      |

Text is flexible by default. Give a nested Box or Stack `shrink={1}` and
`minWidth={0}`, because items in a row otherwise keep their content's minimum.

## Responsive layouts

`below` overrides layout props while the element's own content width is less than
`width`. It follows the container, so the same component works in a page and in a
narrow panel. Pass an array for several breakpoints. The narrowest match wins and
props it does not mention come from the wider rules.

```tsx
<Stack
  direction="row"
  gap="lg"
  below={[
    { width: 720, gap: "sm" },
    { width: 480, direction: "column", align: "stretch" },
  ]}
/>
```

- Children are never remounted. Input values, selection and focus survive.
- The width is measured before the first paint and applied before a resized frame
  is painted. Server-rendered HTML shows the wide layout until React hydrates.
- A row nested in another row hugs its content, so give a responsive one
  `width="fill"`. Its width then follows the space instead of its own layout.
- CSS container queries are not used because an element cannot match a query
  against itself. They would require another element around the children and stop
  the container from hugging its content.

## Grid

- `columns={3}` makes equal tracks. `columns={[200, "1fr"]}` mixes pixels with
  flexible tracks. `fr` tracks in a list may shrink below their content. A string
  is passed to CSS unchanged, for example
  `"repeat(auto-fit, minmax(160px, 1fr))"`.
- Ordinary children are placed automatically. Use GridItem only for a span or a
  position.
- A `span` never exceeds the current number of columns when `columns` is a number
  or a list. When a `below` rule leaves one column, GridItem returns to automatic
  placement and the DOM order becomes the reading order. Check explicit `column`
  positions against each breakpoint with more than one column.

## Text

`as` chooses the HTML element and `variant` the appearance, so a heading level
never depends on its size. Variants are `body`, `title`, `heading`, `subheading`,
`muted`, `caption` and `mono`. `truncate` keeps one line and `lines={2}` limits
the number of lines. `wrap="balance"` evens out short headings.

## Layers and media

- Ordinary children of a Layer set its size. LayerItem is placed on top at a
  corner, an edge or the center. `x` and `y` move it inward, or right and down on
  a centered axis. Negative values hang outside.
- AspectRatio reserves space for any content. Image needs `alt` and uses an empty
  string for decoration. `position="50% 20%"` keeps that part visible when the
  image is cropped. `placeholder` fills the reserved area until it loads.
- Icon is decorative unless it has a `label`. A button with only an icon needs an
  `aria-label` on the button. Icon includes every Nox icon in the bundle. Import
  one from `@lesomnus/nox/icons` when size matters.
- Container centers its content and limits it to `maxWidth`, excluding the
  gutters. The default gutter is 4% of the parent, between 12px and 36px.

## Accessibility

Layout props never reorder the DOM. Order children the way they should be read
and reached by keyboard. A Divider is a semantic separator. Add `decorative` when
a line has no meaning. Divider's `vertical` belongs in a row.

## Tokens

| Props                            | Token names                                                                                                                    |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Gaps, padding, `basis`, `gutter` | `xs` `sm` `md` `lg` `xl`, which are 1, 2, 3, 4 and 6 times `--ui-space`                                                        |
| Colors                           | `text` `value` `muted` `subtle` `brand` `success` `danger` `canvas` `surface` `raised` `field` `selected` `line` `line-strong` |
| `radius`                         | `xs` `sm` `md` `lg` `xl` `full`                                                                                                |
| Text `size`                      | `xs` `sm` `md` `lg` `xl` `2xl`                                                                                                 |
| Text `font`                      | `sans` `mono`                                                                                                                  |
| Icon `size`                      | `sm` `md` `lg`                                                                                                                 |

Raw values also work: numbers are CSS pixels and strings are CSS values.
`themeTokens` maps each name to its CSS as plain data. Its **Primitives / Text /
Tokens** story lists them.

## Overriding styles

Each prop adds one class and one custom property. A host class with the same
specificity wins when its stylesheet comes later, and `style` always wins. Props
that are not set add no declaration.

## Palette presets

These familiar names are entries in the Studio palette and not components. The
search also finds them by the names other tools use, such as SizedBox, Expanded
and Flexible.

| Palette         | JSX                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------ |
| Row             | `<Stack direction="row" align="center" gap="sm">`                                                            |
| Column          | `<Stack gap="sm">`                                                                                           |
| Wrap            | `<Stack direction="row" wrap rowGap="sm" columnGap="xs">`                                                    |
| Center          | `<Stack align="center" justify="center" height={160}>`                                                       |
| Align           | `<Stack direction="row" align="start" justify="end">`, or `alignSelf` on a single child                      |
| Padding         | `<Box padding="md">`, or `padding` on the existing container                                                 |
| Fixed size      | `<Box width={96} height={96}>`                                                                               |
| Fill            | `<Box width="fill">`, or the same props on the child                                                         |
| Shrink          | `<Box shrink={1} minWidth={0}>`, or the same props on the child                                              |
| Split 1:2       | `<Grid columns={["1fr", "2fr"]} gap="md" below={{ width: 480, columns: 1 }}>`                                |
| Title           | `<Text variant="title" as="h1">`                                                                             |
| Heading         | `<Text variant="heading" as="h2">`                                                                           |
| Text field      | `<FormField label="Label"><input /></FormField>`                                                             |
| Text area       | `<FormField label="Label"><textarea rows={3} /></FormField>`                                                 |
| Section columns | `<SectionGroup columns="2fr 3fr" collapseAt={400}>` with a [`SectionColumn`](section-layout.md) on each side |
| Discussion      | `<Stack>` with [comments](comment.md), reactions, a reply and a composer                                     |

## Editing TSX

Run `npm run dev:studio` in the Nox repository. Set `NOX_SCREEN` to open another
file, such as `apps/studio/fixtures/detail.tsx`. The files in that directory are
ordinary React components without layout styles. Storybook and
`examples/consumer/screens.html` render the same ones.

`tooling/catalog` describes the props, slots, app bindings and nesting rules the
editor uses. When you add or rename a prop, update its entry. `npm test` compares
the catalog with the TypeScript API and names the difference. The package has its
data as `@lesomnus/nox/catalog.json`, and no component imports it.
