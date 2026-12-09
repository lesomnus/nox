# SectionLayout

Compose a bounded column of independent entries, each containing related surfaces.
The layout separates entries with generous space while keeping an entry's sections
close together. Section surfaces have no border or shadow.

```tsx
<SectionLayout>
  <article aria-label="Workspace">
    <SectionGroup>
      <Section aria-label="Information">Information fields</Section>
      <Section aria-label="Connection">Connection controls</Section>
      <Section aria-label="Activity">Activity content</Section>
    </SectionGroup>
  </article>
</SectionLayout>
```

- `SectionLayout` supplies the column width, alignment and spacing between entries.
  `align` is `center` by default or `start`. `maxWidth` accepts a CSS max-width value
  or a number in pixels, including `none` for an unbounded column.
- `SectionGroup` groups direct `Section` children with compact gaps. The first and
  last sections keep rounded outer corners, while facing corners stay small.
  A single section keeps every outer corner. Conditional sections update this
  silhouette through CSS, without child counting or extra React state.
- `Section` renders a native section with the shared background, padding and content
  gap. Outside a group it retains its complete rounded outline. Composed components
  may return a Section directly; put ungrouped headers or actions outside the group.

Set `as="button"` to make the whole Section a native button. It retains the same
surface, padding and group corners while sharing Button's InkSparkle, content press
scale, focus, keyboard, disabled and loading behavior. It defaults to `type="button"`.
Use text/icons inside an action section and keep nested links, inputs and buttons
outside it. The host owns confirmation and the action itself.

```tsx
<SectionLayout>
  <SectionGroup>
    <Section as="button" onClick={confirmRestart} aria-label="Restart">
      <span>Restart the workspace runtime</span>
    </Section>
  </SectionGroup>
</SectionLayout>
```

Button options such as `effect="none"` and `effectOptions` remain available.

Use `SectionHeading` as the first child of a `Section` or `TableSection` to share
title typography and action placement. Both surfaces give the actions matching
top and trailing insets. Toolbar buttons use the shared toolbar width and the
heading places an 8px gap between actions. The title renders as `h2` by default.
Use `titleAs` to change its level and `titleId` to label the section.

```tsx
<TableSection aria-labelledby="revision-heading">
  <SectionHeading
    title="Revisions"
    titleId="revision-heading"
    actions={
      <>
        <Button
          variant="toolbar"
          aria-label="Add revision"
          onClick={addRevision}
        >
          +
        </Button>
        <ActionMenu label="Revision actions" items={revisionActions} />
      </>
    }
  />
  <TableScrollArea>{revisionTable}</TableScrollArea>
</TableSection>
```

The layout components forward native attributes, events, refs, className and
style. Use native articles and accessible names to describe entries. Field
layout, forms, data loading and business actions belong to the host.

Visual defaults live in `src/theme/tokens.css` under `--ui-section-*`. Override these
tokens on a layout to adapt the shared widths, spacing, padding, colors and corner
radii. The `--ui-section-heading-*` tokens control the title font family, size,
weight, line height, minimum header height, edge inset and action gap.

Storybook **Layout/SectionLayout** includes grouped records, independent surfaces,
matching headings, start alignment, full width, conditional sections and
whole-surface actions.
