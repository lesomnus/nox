# PageHeader

The title of a page with what belongs to it. For the bar of fixed height at the top of an
[app shell](app-layout.md) use `PageToolbar`.

```tsx
<PageHeader
  breadcrumb={
    <nav aria-label="Breadcrumb">
      <LinkButton href="/projects">Projects</LinkButton>
    </nav>
  }
  title="Lighthouse"
  description="A film in four parts, one per season."
  actions={
    <Button type="button" variant="solid">
      Share
    </Button>
  }
  metadata={
    <>
      <Badge tone="info">In review</Badge>
      <RelativeTime value={changed} />
    </>
  }
/>
```

- `title` is an `h1`. `titleAs` changes the level and not the look. `titleId` is for an
  `aria-labelledby` elsewhere.
- `leading` is before the title, such as a button that goes back. `breadcrumb` is a line
  of its own above it.
- `actions` are at the end. At or below `collapseAt` (480px) of **the width of the
  header** they go below the text. They also wrap among themselves.
- `metadata` is a line of short facts, `tabs` a place for [`Tabs`](tabs.md) below
  everything. Long titles wrap.

It renders a `header` without a surface, a line or outer space. Put it into a
`Container`.

## Keep it in sight

The header has no property for this. Put it into a box that is sticky, directly in the
part of the page that scrolls:

```tsx
<Box background="canvas" style={{ position: "sticky", top: 0, zIndex: 1 }}>
  <Container maxWidth={1120} paddingY="sm">
    <PageHeader title="Lighthouse" actions={actions} />
  </Container>
  <Divider decorative />
</Box>
```

It needs a background, and no element around it may have `overflow`. Keep it to a title
and actions, because a tall header leaves little of a small screen.
