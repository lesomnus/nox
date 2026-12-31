# Drawer and Card

`Drawer` extracts the modal placement and motion of cxz's task-detail view.
`Card` is its separate rounded, translucent card with a compact heading,
inset body and optional footer. Neither component knows about sessions or tasks.

```tsx
import { Drawer, Card, ScrollArea } from "@lesomnus/nox";

<Drawer
  open={open}
  onClose={() => setOpen(false)}
  side="right"
  width={360}
  height={300}
  align="end"
  inset={8}
  aria-label="Task details"
>
  <Card
    fill
    bodyPadding="var(--ui-space)"
    title="Task details"
    close={() => setOpen(false)}
    closeLabel="Close details"
  >
    <ScrollArea
      style={{ flex: 1, minHeight: 0 }}
      scrollbarLabel="Scroll details"
    >
      {content}
    </ScrollArea>
  </Card>
</Drawer>;
```

## Placement and size

- `side`: `left`, `right` (default), `top` or `bottom`. The frame appears at its
  final position. Its content slides in from 24px closer to the edge, then
  slides 4px back toward the edge while fading on exit.
- `width` and `height`: independent CSS sizes. Numbers mean pixels; strings
  support percentages, `rem`, `min()`, `clamp()` and `auto`. They are constrained
  to the available area. A side drawer defaults to 420px wide and stretches
  vertically; a top/bottom drawer defaults to full width and 320px tall.
- `align`: `start`, `center` (default) or `end` on the cross axis. It matters when
  a custom size leaves unused space along the edge.
- `inset`: gap from the walls. The default is two `--ui-space` units (8px).
  Zero is supported. The gap and rounded corners preserve the attached-card
  appearance rather than replacing the whole view.
- `container`: optional HTMLElement whose visible bounds define the overlay.
  Without one the overlay covers the viewport. Resize and ancestor scroll
  update the bounds. The overlay is portaled to document.body to avoid clipping
  or stacking contexts.
- `modal`: defaults to true and blocks interaction with the page. Use
  `modal={false}` with a container to keep outside controls, such as a toolbar,
  usable while the container content is inactive.

Both dark and light themes use the standard Nox dialog tokens. Card's
appearance is intrinsic; no app CSS, provider or example-specific correction is
required. Portaled text preserves the container's typography, or the opener's
when no container is supplied; explicit typography in `style` takes precedence.
`classNames.frame` / `classNames.backdrop` customize the corresponding
Drawer slots, and `--ui-drawer-backdrop` changes its default 22% black dimming.

## Page sheet

`PageSheet` slides up from the bottom and keeps a strip of the receding page
visible at the top. It uses a viewport-sized modal dialog. Use `Card fill` for
the sheet surface with rounded top corners and a flush bottom edge.

```tsx
import { Card, PageSheet } from "@lesomnus/nox";

<PageSheet open={open} onClose={close} aria-label="Activity">
  <Card fill title="Activity" close={close} closeLabel="Close activity">
    {content}
  </Card>
</PageSheet>;
```

For a responsive surface, keep one `Drawer` and set
`presentation={compact ? "page-sheet" : "drawer"}` using the app's breakpoint.
Page sheet presentation fills the available frame even when the drawer or its
panels have a width or height. It uses modal focus and dismissal, with optional
browser history behavior handled by the caller through `open` and `onClose`.

Use `--ui-page-sheet-inset`, `--ui-page-sheet-radius`, `--ui-page-sheet-duration`,
`--ui-page-sheet-background` and `--ui-page-sheet-page-background` to match the
sheet and the page behind it to the app's styles. Reduced motion shows the
stacked layout immediately.

## Content and lifecycle

Drawer accepts arbitrary children. Card is optional and works on its own
inside any sized parent. Use `fill` to stretch the card into the drawer frame
and `bodyPadding="var(--ui-space)"` for the compact task-detail body. Compose
Nox ScrollArea for long content while the heading and footer stay visible.
Within a drawer, Card uses its compact dialog heading and reveals its content
over a separate glass layer. Cards without a footer use the same inset at the
bottom of the body as at the sides. See [Card](card.md) for its props.

Set `panels` to an array of `{ id, children, width?, height? }` and set
`activePanel` to the selected ID to switch content under one overlay. Each
panel can override the drawer's dimensions. The first panel is selected when
`activePanel` is omitted. The outgoing panel fades as the new one reveals, and
focus moves to the active panel.

The host controls `open`. Escape and a pointer click beginning and ending outside
the frame request `onClose`; `dismissible={false}` disables both. Content actions
remain host-owned. Provide `aria-label` or `aria-labelledby` on Drawer and a label
for any close button. Native dialog provides modal semantics; keyboard focus
stays inside. `initialFocus` chooses an element ref; otherwise native dialog
focuses its first control. When it starts to close, focus returns to the opener unless
`restoreFocus={false}`. `onClosed` fires after exit or visible unmount, once per
visible lifecycle. StrictMode effect replay does not report a completed close.

Closing retains the overlay until its content and backdrop finish fading.
Reopening cancels a pending close; animations inside user content do not delay
closure. Reduced motion removes entry and exit animations. Unmounting cleans up
the native modal, observers and scroll listeners.

See **Components/Drawer** for all directions, independent sizing, contained
placement, panel switching, long scrolling content and protected dismissal.
**Components/Card** shows the standalone surface.
