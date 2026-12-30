# ScrollArea

A bounded scroll viewport with native wheel/touch scrolling, a centered growing
rail, capped handles, hover/focus/drag visibility and background-colored edge
fades. It needs no application styles, router or provider. Supply a bounded
height, or put it in a flex parent whose height is constrained. In a flex
parent, such as a Stack, it takes the space that is left, unless `style` has a
`height` in pixels or another fixed unit: `style={{ height: 320 }}`. In a column
such a height wins over the free space. A percentage does not.

```tsx
import { ScrollArea } from "@lesomnus/nox";
import "@lesomnus/nox/styles.css";

<ScrollArea className="document-scroll" scrollbarLabel="Scroll document">
  <Article />
</ScrollArea>;
```

## Scrollbar offset

`scrollbarOffset` is an optional signed pixel distance from the container edge to
its visual handle's center. Positive values move the handles inside the
container; negative values move them outside. Zero centers each handle on its
corresponding edge. Fractional values
are supported. By default the vertical handle is centered 8px outside the
viewport and takes no space from the content. The horizontal handle stays
inside the bottom edge. Leave room for the vertical rail outside its parent
or use a positive offset inside a clipping container.

`scrollbarSide="left"` moves the vertical rail and its content clearance to the
left edge. The default is `"right"`. Offset signs have the same meaning on either
side; horizontal scrolling stays at the bottom. `ValueMenu` also accepts these
two props for its scrolling choices.

```tsx
<ScrollArea
  className="document-scroll"
  scrollbarOffset={offset}
  horizontalScrollbar
  scrollbarLabel="Scroll document"
  horizontalScrollbarLabel="Scroll columns"
>
  <WideDocument />
</ScrollArea>
```

Clearance follows the handle's overlap with the content: inset handles reserve
reading space, while handles moved fully outside leave the full viewport width
and height available. `--ui-scroll-area-content-inset` can override the vertical
clearance. The native viewport still clips its content and inherits the root
radius; edge fades keep their rounded corners. Hover, proximity, drag, focus and
keyboard behavior are unchanged.

Offsets do not allocate space outside the component. Leave room beside and below
the area when using negative values, for example with padding on its parent. A
clipping ancestor can still hide the handles; this component does not portal
through ancestor overflow or change neighboring layouts. Neither axis shows a
handle unless its content overflows.

## Composition and control

`wheelBehavior` defaults to `"native"`. Use `"instant"` to own a wheel sequence
from its first cancelable event and avoid browser-generated wheel animation.
Each frame still writes the native scroll offset with `behavior: "instant"`.

In this mode, `wheelSmoothing` controls JS easing with a time constant in
milliseconds (default **70**). Set it to **0** for immediate movement. Successive
inputs accumulate into one clamped target; an exponential approach cannot
overshoot it or retain pressure beyond a boundary. Reversing direction drops
the unfinished movement in the old direction. Fractional input is preserved.
Reduced-motion preference disables easing. Dragging, keyboard/focus/pointer
interaction, or an external scroll cancels pending motion.

Shift continues to scroll horizontally. Ctrl+wheel stays native, and nested
scrollers can consume their own input. An already non-cancelable incoming gesture
uses the boundary guard instead of applying a second scroll. Keyboard, focus
and touch navigation remain native in both modes.

`viewportRef` exposes the native scroll element. `onScroll` receives that
viewport's scroll events. `className`, `viewportClassName`, `contentClassName`
and `classNames` customize slots without replacing scrolling behavior.
`horizontalScrollbar` adds horizontal pointer/keyboard navigation; name it with
`horizontalScrollbarLabel`. Vertical handles support arrows, Page Up/Down and
Home/End. Horizontal handles use left/right arrows and the same page/end keys.

Hovering a rail keeps its scrollbar visible, including inset and outside offsets.
A primary pointer press on the empty rail centers the handle at that position,
clamped to the scroll range. Keep holding to drag from there. Pressing the handle
itself retains its grab position. Both axes focus their scrollbar for subsequent
keyboard navigation; an area without overflow has no interactive rail.
Wheel and trackpad events over either rail scroll the native viewport too.
At the boundary, rail wheel events follow the viewport's `overscroll-behavior`
for the requested axis: `contain` and `none` keep the parent from scrolling;
`auto` allows native chaining. Set the policy on `viewportClassName` or through
`viewportRef`. `none` also suppresses the viewport's native overscroll affordance.
Contained viewports also consume continuing wheel input once all requested axes
are at an edge, snapping the native position to that limit to end a lingering
smooth-scroll animation. Ordinary scrolling, Ctrl+wheel, and nested scrollers
that can still consume the input retain their native behavior. The final pixel
of fractional native offsets counts as the edge for fades and boundary handling.

The area paints its own background, which is `surface` by default. Override
`--ui-scroll-area-background` to match the containing surface and fades, for
example with `themeTokens.color.canvas` in `style`. `ref` is the element around the viewport and its scrollbars.
Backdrop blur applies only inside the thin translucent rail line through
`--ui-scroll-area-rail-blur`. The wider pointer target stays invisible;
there is no surrounding blur surface. The foreground handle stays sharp.
Geometry, color, motion, gap and fade defaults live in `src/theme/tokens.css`.
Reduced motion disables visual transitions. Content fetching, virtualization
and ancestor clipping policy belong to the caller.

Changing edge-fade values are written to the top/bottom overlay slots rather
than the common container, keeping them out of the scrollable content's inherited
styles. Geometry is read before painting either fade. ResizeObserver supplies
the initial measurement; equal geometry does not request another React render.

Storybook **Layout/ScrollArea** covers long/short/no overflow, growing content,
horizontal scrolling, outside handles, zero/negative offsets and no overflow.
