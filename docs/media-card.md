# MediaCard

A picture or a video with a title, for a gallery or a grid of records.

```tsx
<Grid columns="repeat(auto-fill, minmax(min(100%, 240px), 1fr))" gap="md">
  <MediaCard
    href="/clips/12"
    src={clip.poster}
    title={clip.name}
    metadata="12 min"
    topStart={<Badge tone="info">In review</Badge>}
    center={
      <Button iconOnly variant="solid" aria-label="Play" onClick={play}>
        <Icon name="play" />
      </Button>
    }
  />
</Grid>
```

- With `href` or `onClick` **the whole card** is a link or a button with the name of the
  title. `actions` and `center` stay buttons of their own, because the link is only
  around the title in the HTML and covers the rest. For the router of an app call
  `preventDefault` in `onClick` and navigate there.
- `src` is the picture. It is decorative unless `alt` describes it. While it loads the
  area has its final size, and a sign takes its place if it fails or if there is none.
- `media` replaces it with something else, such as a `video`, which fills the area.
- `ratio` is the shape of the area, `"16 / 9"` by default.
- `topStart`, `topEnd` and `center` are on top of the media. Give what you put there a
  background, as [`Badge`](badge.md) and `Button variant="solid"` have. Start and end
  follow the direction of the text.
- The title takes at most two lines. `titleAs` is its level, `h3` by default.

It renders an `article`. In a `Grid` all cards of a row are equally high.
