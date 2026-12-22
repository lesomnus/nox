# Design guidelines

For a complete console, start with [App layout and resource pages](app-layout.md).

## Mirror spacing across container edges

When a button inside a toolbar or panel opens an adjacent popup, prefer equal
spacing on either side of the container edge: the button's inset inside the
container should match the popup's gap outside it. Measure from the visible
facing border edges: exclude the container border from the inner empty space,
and measure the outer gap from the outside of that border. This is a recommendation for
adjacent popups, not a rule for centered modals.

For a popup above a toolbar:

- Inner inset = button top − toolbar top − toolbar top border width.
- Outer gap = toolbar top − popup bottom.
- Prefer outer gap = inner inset.

For a popup to the right of a panel:

- Inner inset = panel right − panel right border width − button right.
- Outer gap = popup left − panel right.
- Prefer outer gap = inner inset, with popup top aligned to button top.

Use current geometry rather than copying padding values into application code.
For `ActionMenu`, `gap` measures the distance from the trigger itself, so the
above-toolbar case uses twice the inner inset plus the intervening border:

```tsx
function mirroredToolbarGap(trigger: HTMLButtonElement) {
  const toolbar = trigger.closest(".toolbar");
  if (!toolbar) return 4;
  const border = parseFloat(getComputedStyle(toolbar).borderTopWidth) || 0;
  const inset = Math.max(
    0,
    trigger.getBoundingClientRect().top -
      toolbar.getBoundingClientRect().top -
      border,
  );
  return 2 * inset + border;
}

<ActionMenu
  placement="above"
  gap={mirroredToolbarGap}
  label="More"
  items={items}
/>;
```

Use `position` for custom origins such as panel-relative right-side alignment.
Anchor the popup's near edge directly where possible, so changes in content
height do not change the gap. Viewport bounds and access to menu items take
priority over exact symmetry when space is limited.

## Concentric nested corners

For uniformly inset rounded controls, prefer an outer corner radius equal to
the inner radius plus padding and border thickness. Keep actual measurements
in the CSS tokens rather than duplicating them as independent constants.

## Integer menu geometry

Use whole CSS pixels for resting menu and control dimensions. Keep text in
stable label slots with explicit pixel line heights; glyph advances should not
size buttons or shortcut keycaps. ActionMenu uses a 198px default surface: its
192px interior divides into three 64px actions. Fit narrower viewports by
rounding the interior to a multiple of every action-row column count, and round
viewport height limits down. Keep shortcut keycaps 20px tall so rows retain
their 32px height. ScrollArea rounds its drawn rail and thumb sizes while
retaining native fractional scroll offsets and shared drawing/drag metrics.

## Loaded and updated values

Use AnimatedText slide motion for initial or changed data without resizing its
value slots. CompactNumber and DurationDisplay accept the same motion options
and preserve dimmed padding digits, separators and units. `animateInitial`
reveals a first value from blanks. A host can use `shouldAnimate(element)` to
sample viewport and clipping ancestors at the instant data changes. Return
false for offscreen values so they commit immediately. A visibility observer
only cancels active motion when the value leaves view; it never starts motion
on scroll entry. Use a top-left spatial base delay for a value's first changed
character and bounded random delays for its remaining characters. Honor reduced
motion through AnimatedText's shared preference handling.

## Stable layout during loading

Keep the position and size of sections, controls and their neighbors stable as
data loads, refreshes, returns empty or fails. Keep headings and actions in
place. Reserve space with placeholders that match the final layout or give a
variable-length body a bounded slot and let its contents scroll. Put status
and error feedback inside the same slot or in an area reserved for feedback.

Size the slot for the available space and the content it needs to hold. A
viewport or container resize can reflow the layout. Choose column thresholds
from the minimum usable width of the relevant controls and tables. Use CSS
grid or container queries for layouts embedded in a parent whose size can
vary independently. See [bounded sections](section-layout.md#bounded-sections).

## Fixed-width numeric displays

Use shared numeric components rather than formatting metrics independently.
CompactNumber uses canonical SI magnitudes and up to three significant digits,
truncating extra decimals: `6547000 → 6.54M`, `12345 → 12.3K`. Do not choose a
smaller unit to retain extra precision. Unloaded compact values use `----·`.
Animate changes to fetched data; locally determined calendar dates and their
relative-age labels stay static.
Keep significant digits at the normal foreground brightness, padding zeroes
at `--ui-shade-65`, and units at the intermediate brightness used by
`CompactNumber` (78% foreground mixed with the background). Use tabular
monospace digits and stable slots so changing values do not shift nearby UI.
When digit, decimal or padding roles change, retain the old color through the
start delay and transition to the new role over the slide. Retarget from the
currently visible color if an update interrupts the transition.
`DurationDisplay` renders nine cells as `00d00h00m`, with the padding zero in
each field dimmed and each unit at intermediate brightness. Actual zero values
remain readable, except a zero day field: dim the entire `00d`, including its unit. Use `rounding="ceil"` for remaining time; callers own the clock.
Unknown values render `--d--h--m`; values of 100 days or more render
`++d--h--m` without widening the display. Accessible labels retain the value.

## Popup reveal motion

Use `DialogReveal` for custom popup surfaces that need the same effect as
`ActionMenu`'s `effect: "reveal"`. The outer frame stays on its final pixel grid
and fades in; only its contents receive the directional mask, subtle motion
and blur. Do not introduce a separate clip-path wipe or animate thin borders.
Both use the shared reveal duration/easing and respect reduced motion.

## In-place overlays

An **in-place overlay** expands a value at its existing text origin and baseline,
keeping its typography. Use this term for selected ValueMenu rows and expanded
identifier hints; align the actual text rather than the surrounding box.
`Popover` supports `placement="in-place"`. It uses a portal to escape container
clipping and wraps long values at the viewport edge while keeping the text origin
fixed. Verify discrepancies with geometry and raster comparisons rather than adding
arbitrary pixel offsets. Adjacent hints remain available through the default placement.

Render the complete expanded value and its background as one overlay surface.
Keep the anchor in layout and available for pointer and keyboard interaction,
but hide its paint while the in-place overlay is visible. Do not stitch a retained
prefix to a cutout in the overlay: separate backgrounds and outlines can expose
a seam or clip the continuation. Check alignment at fractional device scales as
well as in scrolling containers.
