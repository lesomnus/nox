# Spinner

Something is on its way, and nobody knows how long: the start of an app, or a check that
the next page waits for.

```tsx
<Stack align="center" justify="center" minHeight="100dvh">
  <Spinner>Signing in…</Spinner>
</Stack>
```

It is a `role="status"`, as large as the text around it: set `style={{ fontSize: 24 }}`
for a larger one. Without a text a screen reader hears "Loading…", which goes through
`translate` of the [`UIProvider`](../README.md#translation).

It turns in steps where [effects](effects.md) are reduced, and slowly for a person who
asked for less motion.

| Use                                                                    | For                                  |
| ---------------------------------------------------------------------- | ------------------------------------ |
| `Spinner`                                                              | A start or a check without any shape |
| [`Skeleton`](skeleton.md), `pending` of a [`List`](list.md) or a table | Content whose shape is known         |
| `loading` of a [`Button`](button-loading.md)                           | The action that somebody pressed     |
| [`Progress`](progress.md)                                              | Work with a known end                |
