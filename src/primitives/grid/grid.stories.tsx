import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Box,
  Button,
  FormField,
  Grid,
  GridItem,
  Section,
  Stack,
  Text,
} from "../../index";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Primitives/Grid",
  args: { width: 480 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

/** Two fields that stack below 480px of available width. */
export const FieldsBelow: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Grid
        columns={2}
        below={{ width: 480, columns: 1 }}
        gap="md"
        data-testid="grid"
      >
        <FormField label="Display name" htmlFor="grid-name">
          <input id="grid-name" defaultValue="Lin Park" />
        </FormField>
        <FormField label="Locale" htmlFor="grid-locale">
          <input id="grid-locale" defaultValue="ko-KR" />
        </FormField>
      </Grid>
    </Frame>
  ),
};

/** Flexible tracks keep 1:2 even when a cell has long content. */
export const OneToTwo: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Grid columns={["1fr", "2fr"]} gap={12} data-testid="grid">
        <Box padding="md" background="raised">
          Owner
        </Box>
        <Box padding="md" background="raised" overflow="hidden">
          averylongunbrokenidentifierthatdoesnotfitinsideitscolumn
        </Box>
      </Grid>
    </Frame>
  ),
};

/** A fixed track next to a flexible one, with separate row and column gaps. */
export const FixedTrack: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Grid columns={[120, "1fr"]} rowGap={4} columnGap={20} data-testid="grid">
        {["Owner", "Lin Park", "Status", "In review"].map((text) => (
          <Box key={text} padding="sm" background="raised">
            {text}
          </Box>
        ))}
      </Grid>
    </Frame>
  ),
};

/** Several breakpoints, spans, explicit cells and a changing child count. */
export const Placement: Story = {
  render: function Placement({ width }) {
    const [count, setCount] = useState(3);
    return (
      <Frame width={width}>
        <Stack gap="md">
          <Grid
            columns={4}
            below={[
              { width: 720, columns: 2 },
              { width: 400, columns: 1, gap: "xs" },
            ]}
            gap="sm"
            data-testid="grid"
          >
            <GridItem span={3} padding="md" background="selected">
              Span 3
            </GridItem>
            <GridItem
              column={1}
              row={2}
              padding="md"
              background="selected"
              data-testid="placed"
            >
              Column 1, row 2
            </GridItem>
            {Array.from({ length: count }, (_, i) => (
              <Box key={i} padding="md" background="raised">
                Item {i + 1}
              </Box>
            ))}
          </Grid>
          <Stack direction="row" gap="sm">
            <Button type="button" onClick={() => setCount(count + 1)}>
              Add item
            </Button>
            <Button
              type="button"
              onClick={() => setCount(Math.max(0, count - 1))}
            >
              Remove item
            </Button>
          </Stack>
        </Stack>
      </Frame>
    );
  },
};

/** Cards are as high as what is in them. `align="stretch"` makes them equal. */
export const Cards: Story = {
  render: () => (
    <Stack gap="xl">
      {([undefined, "stretch"] as const).map((align) => (
        <Grid
          key={String(align)}
          columns={2}
          gap="md"
          align={align}
          data-align={align ?? "none"}
        >
          <Section>
            <Text>One line</Text>
          </Section>
          <Section>
            <Box height={160} background="surface" />
          </Section>
        </Grid>
      ))}
    </Stack>
  ),
};
