# Navigation and record details

See [App layout](app-layout.md) for a complete list and detail screen using ResourceLink.

These components bring the compact resource views refined in cxz into Nox.
They accept ordinary React values and callbacks. They do not import a router,
API schema, clipboard permission prompt, application translations, or storage.

## Native selection and copy controls

`Checkbox` keeps a native checkbox input for form submission, labels, keyboard
activation and disabled behavior. It supports controlled and uncontrolled values,
an input `ref`, and `indeterminate`. Supply an accessible name with a surrounding
label, an external label and input ID, or `aria-label`. Its CSS is scoped; it does
not change host checkbox styles. Override `--ui-checkbox-size` to adjust its size.

`CopyButton` copies `value` on activation using the browser clipboard API.
It reports success or failure in its hover/focus hint and a live status region,
and prevents duplicate activation while the write is pending. `onCopied` and
`onCopyError` let the caller also provide application feedback. Clipboard writes
require a secure browser context and may be denied; the component does not request
permission on mount. Built-in labels use `UIProvider` translations.

`IdentifierValue` displays a fixed-width prefix with an in-place full-value hint
and a compact copy control. Copy always uses the complete original value.
`prefixLength` changes the reserved text width, `copyable` hides the copy control,
and `copyLabel` customizes its accessible label. Empty values use `empty`.
The overlay uses `Popover`, so expanded identifiers can escape clipped
containers while keeping the original text origin and baseline.

## Dates and information fields

`DateTime` hides the offset with `showOffset={false}`. `showTime={false}` leaves the
local date alone, such as `2026-10-20`, also in the `datetime` attribute. It accepts a `Date`, epoch milliseconds, or a date string. It displays the
viewer's local calendar time and numeric UTC offset for that instant, including
daylight-saving changes. `timeZone="Asia/Seoul"` shows it in that zone instead, and
`timeZone` of `UIProvider` does so for a whole app, which also gives a server and the
browser the same text. An unknown zone throws a `RangeError`. Separators are muted. A native `time` element retains
the UTC instant in `datetime`; absent or invalid values use `empty`.
API timestamp objects belong in the consuming application's adapter.

`format` writes the date as the language of the reader does, with the options of
`Intl.DateTimeFormat`. The language is `locale`, or the one of `UIProvider`. It replaces the
fixed form, so `showTime` and `showOffset` do nothing then, and a missing date is a dash:

```tsx
<DateTime
  value={asset.acquired}
  format={{ dateStyle: "medium" }}
  locale="ko" // 2025. 1. 30.
/>
```

`FieldLabel` adds an optional help icon to a label. Its description uses a
portaled `Popover`, available on hover or keyboard focus and dismissed with
Escape. Help labels can be translated through `UIProvider`.

`DescriptionList` renders rows as a semantic `dl` with consistent label and value
typography. Each row has `label`, `value`, optional `description` and optional
stable `id`. A label can be an element. Give such a row an `id` if rows can move.
Text is in the text font. Set `mono` on a row, or on `DescriptionListDetails`, for an
identifier or code. Values can contain controls, dates, identifiers or arbitrary React
content. Missing values use `empty`; numeric zero remains visible. `columns` is
1, 2, 3 or a list of weights. With `collapseAt={480}` the list has one column while it
is 480px wide or narrower. Without it the columns stay.

`EditableValue` aligns its text with a plain value without adding layout space
for its padded hit area. Its own styles extend that padding around the text,
so editable and read-only fields share the same text origin and row height.
The input opens over the padded control with the same text position; callers
do not need offsets or example-specific styles.
When used in a description list, the field's `dt` label also remains above the
editing backdrop at its original position and typography. The label returns
to normal when editing closes; no additional wiring is required.

```tsx
import { DateTime, DescriptionList, IdentifierValue } from "@lesomnus/nox";

<DescriptionList
  rows={[
    { label: "ID", value: <IdentifierValue value={record.id} /> },
    { label: "Name", value: record.name },
    { label: "Created", value: <DateTime value={record.createdAt} /> },
    {
      label: "State",
      value: record.state,
      description: "Current availability.",
    },
  ]}
/>;
```

## Persistent navigation

`NavigationPanel` composes a fixed header, optional right-aligned `actions` and
an inset `ScrollArea`. The header remains outside the scroll viewport. Hovering
the header does not reveal the body handle. The panel shares body/radius tokens
with `Card`, and header actions share its footer spacing token. The body
uses the tighter control inset, keeping external whitespace compact.

Give the panel a bounded height, directly or through its parent layout.
`scrollAreaProps` exposes viewport refs, scroll callbacks, slot class names and
the scrollbar's accessible label. The caller supplies item data, selection,
routing and fetching; `PanelItem` and `PanelItemAnchor` can render the items.
Application-specific unread tracking stays outside this component.

See **Integration/RecordBrowser** for the components used together without an
application stylesheet or service. Individual stories include empty, disabled,
mixed, editable and light-theme cases. Source CSS tokens remain the source of
truth for dimensions and spacing.

RelativeTime supports a compact form while preserving locale and automatic clock updates:

```tsx
<RelativeTime value={createdAt} compact /> // en: "5m ago", "in 2h"
```

Compact uses Intl.RelativeTimeFormat's narrow units and numeric quantities, including
"1d ago" rather than "yesterday" in English. Values less than a minute from now
still show the locale's "now". The default remains long ("5 minutes ago"). The
formatter also accepts `formatRelativeDateTime(date, locale, now, { compact: true })`.
See Components/RelativeTime for default, compact, future and Korean examples.
