# Layout primitives

Import the stylesheet once. Layout primitives support native props, refs and inline style overrides. Storybook’s **Layout / Primitives** includes a responsive group and an overlay.

```tsx
import "@lesomnus/nox/styles.css";
import { Stack, Text, Spacer, Button, Grid, Box } from "@lesomnus/nox";

export default function Team() {
  return (
    <Stack width="100%" maxWidth={720} padding="lg" gap={12}>
      <Stack direction="row" align="center" gap="sm">
        <Text as="h2" variant="heading">
          Team
        </Text>
        <Spacer />
        <Button type="button">Invite</Button>
      </Stack>
      <Grid columns={2} below={{ width: 480, columns: 1 }} gap="md">
        <Box padding="sm">Design</Box>
        <Box padding="sm">Engineering</Box>
      </Grid>
    </Stack>
  );
}
```

- Box sets bounds, padding, radius, background, border and overflow. Combine width and maxWidth with a centered margin for bounded content.
- Stack defaults to a column. Use direction, align, justify and wrap for flex layouts. Spacer grows along the main axis. Divider stretches across it. Use vertical on a divider inside a row, and decorative for a purely visual line.
- Gap and padding accept CSS pixels or xs, sm, md, lg and xl. Tokens multiply the inherited `--ui-space` by 1, 2, 3, 4 and 6 respectively.
- Grid accepts a count or CSS track list. The optional below rule switches at a strict lower bound on the grid’s content width. GridItem accepts span and rowSpan. Choose spans that fit the narrowest layout.
- Text separates semantics (as) and presentation (variant). Use truncate for single-line overflow.
- Layer provides the positioning context. Normal children size it. LayerItem overlays content with a corner or center anchor and x/y offsets. AspectRatio reserves space. Image requires alt and accepts fit, position and ratio. Use the existing semantic icon exports for actions.

## Editing TSX

In the Nox repository, run `npm run dev:editor`. Select the outer Stack and set Gap to 12. Press Enter and inspect the change to `apps/visual-editor/fixtures/profile.tsx`. Change the number in a code editor and save to see the reverse update. Work on a copy if you want to keep the original example unchanged.
