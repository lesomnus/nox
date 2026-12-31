# LinkButton

`LinkButton` renders a native anchor with a compact outline, an ellipsized label
and a trailing arrow, as used in Table's Selectable account column.

```tsx
import { LinkButton } from "@lesomnus/nox";

<LinkButton href="/accounts/personal">Personal account</LinkButton>;
```

Native anchor attributes, click handlers, refs, `className` and `style` pass
through. Browser navigation, modifier clicks, keyboard activation and opening
in another tab keep native link behavior. It has no dependency on a router.
Use `trailing={null}` to omit the arrow or provide another decorative node.
The trailing element is hidden from assistive technology; include essential
information in the label. Set a width for truncation or `width: 100%` to fill
a table cell.

Theme tokens: `--ui-link-button-height` (32px), `--ui-link-button-border`,
`--ui-link-button-hover-border`, `--ui-link-button-color` and
`--ui-link-button-hover-background`. Table's example overrides the height
token to match its row size.

Use `variant="text"` for a link inside a text, a breadcrumb or a value. It has the font
and the color of the text around it and an underline, breaks with the line, and has no
arrow of its own.

```tsx
<nav aria-label="Breadcrumb">
  <LinkButton variant="text" href="/assets">
    Assets
  </LinkButton>
</nav>
```

Use `variant="table"` for a filled link that spans its cell, with an optional
`icon`, a secondary line in `detail` and the trailing arrow. It shares the
[row-aware colors](table.md#buttons-that-follow-a-row) of
`ButtonAnchor`. Hovering the row gives the link a small lift, a selected row
adds emphasis, and hovering the link strengthens the highlight. Use `inactive`
for a muted link that remains navigable. Override the geometry with
`--ui-table-link-height` or `--ui-table-link-radius`.

Alone in its cell the link is as high as the row. With other content in the cell it is as
high as its text. For a second line below the name use `detail`, which is a part of the link
and is cut like the name. `ResourceLink` has it as well.

A table has one in every row, so a table link is light: it has no ink unless you set
`effect="sparkle"` or `effectOptions`. It is as large as the text of its cell, or as
`--ui-table-link-font-size` says, and a name that is cut has the whole text in the tooltip
of the browser. Give it a `title` of your own to replace that.

With `plain` the table link has no surface until the pointer is on it. Use it where a
filled link in every row is too much, such as a long list on a light page. `ResourceLink`
takes `plain` as well.

The `icon` uses `--ui-icon-size` and has equal spacing on either side. The
default press animation scales the text and keeps the icon and arrow steady.
Mark a decorative icon with `aria-hidden`. Use `leading` for custom content
such as an overlaid status marker.

```tsx
<LinkButton
  variant="table"
  href="/sessions/oak"
  detail="oak"
  icon={<NoteIcon aria-hidden="true" />}
>
  Release notes
</LinkButton>
```

See Storybook **Components/LinkButton** for inline and table-row examples.
