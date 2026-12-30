# Badge

A short word about the state of something. It cannot be pressed.

```tsx
<Badge tone="success" dot>
  Active
</Badge>
```

- `tone`: `neutral` (default), `info`, `success`, `warning` or `danger`. The color
  alone says nothing to somebody who cannot see it, so the word has to say the state.
- `size`: `xs`, `sm` (default) or `md`, the sizes of `Text`.
- `dot` adds a dot in the color of the tone. `icon` adds a small icon instead. Both are
  decorative.

It is as wide as its text, also in a `Stack` or a `Grid`, and ends with an ellipsis where there is less room. The
background is opaque, so a badge can be read on every surface and on a picture. It
renders a `span` and takes its attributes and `ref`.

## Badge or something else

| You need                                 | Use                                                          |
| ---------------------------------------- | ------------------------------------------------------------ |
| The state of a record                    | `Badge`                                                      |
| Tags that a person adds and removes      | `TagInput`                                                   |
| A file or an attachment                  | [`FileChip`](file-chip.md)                                   |
| A count or a dot on an icon              | `BadgedIcon`                                                 |
| A filter or an option that can be chosen | `SegmentedControl`, `ToggleButton`, [menus](choice-menus.md) |
| A message with a sentence                | [`Alert`](alert.md)                                          |

If a badge changes while somebody looks at the page and they have to know, put it into
an element with `role="status"`.

## Colors

`info`, `success`, `warning` and `danger` are also names in
[`themeTokens.color`](primitives.md#tokens). The text of a badge is mixed with the text
color of the theme so that it has a contrast of at least 4.5:1 in both themes.
