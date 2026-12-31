# Skeleton

`Skeleton` is a decorative loading placeholder. Import it from `@lesomnus/nox`.

```tsx
<section aria-busy="true" aria-label="Profile">
  <span role="status">Loading profile…</span>
  <SkeletonGroup>
    <Skeleton variant="circle" width={40} />
    <Skeleton width="60%" />
    <Skeleton variant="rect" height={100} />
  </SkeletonGroup>
</section>
```

It renders a noninteractive `span` with `aria-hidden="true"`. Announce loading
once on the containing region rather than on every placeholder. Skeletons do
not accept children. Native attributes, refs, class and style are supported.

- `variant`: `text` (default, 100% width and 1em height), `rect` (100% width,
  40px height), or `circle` (32px diameter).
- `width` and `height`: CSS lengths or numeric pixel values. For a circle,
  set width to change its diameter; aspect ratio preserves the shape.
- `animated`: defaults to true. Set false for a static placeholder. The shimmer
  stops continuous animation with `prefers-reduced-motion`, showing one still
  frame.

A Skeleton outside a group draws its wave with CSS, so a page can show as many as it
needs. In a `SkeletonGroup` one `InkSparkle` canvas draws the wave for all of them. Use
the group for a wave that runs through several shapes, not for speed.

Override `--ui-skeleton-background`, `--ui-skeleton-ink-color`, `--ui-skeleton-radius` or
`--ui-skeleton-duration` (1600ms) on an instance or ancestor. `--ui-skeleton-highlight`
colors the sparkles, which only a canvas has. Colors follow the dark/light theme.

`sparkleOptions` accepts the same normalized RGBA `color`/`sparkleColor`, millisecond
`duration`, `seed` and `origin` as InkSparkle, overriding these defaults. On a Skeleton
outside a group it draws an InkSparkle for that one placeholder. All ink shares one WebGL
context, but each of these is a canvas that is drawn for every frame, so use it for a few at
most.

## A continuous group

```tsx
import { Skeleton, SkeletonGroup } from "@lesomnus/nox";

<SkeletonGroup
  style={{ display: "flex", gap: 16 }}
  sparkleOptions={{ duration: 2400 }}
>
  <Skeleton variant="rect" width={160} height={80} />
  <Skeleton variant="rect" width={160} height={80} />
</SkeletonGroup>;
```

`SkeletonGroup` renders a relative `div` and accepts native div props and ref.
It does not choose a layout; use normal flex, grid or block styles. Descendant
Skeletons share **one canvas and one animation clock**. An InkSparkle wave
expands from diagonally outside the group's top-left corner and passes through the whole
surface. Rounded SVG masks expose it only inside the placeholders, so it
crosses A, disappears in the gap, and continues into B instead of restarting
inside each box. The effect never changes placeholder dimensions.

Set `sparkleOptions={{ origin: [-40, -40] }}` to choose its fixed center.
Coordinates are local CSS pixels: `[0, 0]` is the group's top-left corner;
negative X/Y values place the center outside. The default is `[-d, -d]`, where
`d` is 10% of the group's shorter side, recalculated when the group resizes.
Custom coordinates remain fixed pixel values on resize. A standalone Skeleton with
`sparkleOptions` has its center outside the left edge and also accepts an explicit origin.

Registration follows the nearest group, including across ordinary nested
wrappers. Shapes and masks update on membership, resize, layout changes and
scrolling. Late additions join the existing wave. Groups have independent
surfaces; nested groups own their own members.

Set `SkeletonGroup.animated={false}` to disable the entire group's effect.
Individual `Skeleton.animated={false}` placeholders are excluded from its mask.
The group owns duration and colors through its `sparkleOptions` or CSS tokens;
individual `sparkleOptions` apply to standalone Skeletons only. InkSparkle respects
reduced motion and document visibility. If WebGL2 is unavailable, the base
placeholders remain visible.

See **Components/Skeleton → Grouped** for A→B continuity, **SeparateGroups** for
independent surfaces, **GroupedOrigin** for editable X/Y coordinates and
**DynamicGroup** for membership/resizing. Profile and
**Components/Table → Loading** also use one shared group.
