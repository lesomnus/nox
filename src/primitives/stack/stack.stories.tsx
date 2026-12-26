import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Box, Button, FormField, Spacer, Stack, Text } from "../../index";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Primitives/Stack",
  args: { width: 480 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

const longTitle =
  "Quarterly accessibility review for the shared component library";

/** The title gives up space and the action keeps its width. */
export const FixedAction: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack
        direction="row"
        align="center"
        gap="sm"
        padding="md"
        radius="lg"
        background="surface"
      >
        <Text as="h2" variant="heading" width="fill" truncate>
          {longTitle}
        </Text>
        <Box width={96} data-testid="action">
          <Button type="button" variant="solid" style={{ width: "100%" }}>
            Save
          </Button>
        </Box>
      </Stack>
    </Frame>
  ),
};

/** Fill takes its share even when the content is small. Flexible does not. */
export const ExpandedAndFlexible: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="lg">
        {["Lin", longTitle].map((name) => (
          <Stack key={name} gap="xs">
            {(["fill", "flexible"] as const).map((kind) => (
              <Stack
                key={kind}
                direction="row"
                align="center"
                gap="sm"
                data-row={kind}
              >
                <Box
                  {...(kind === "fill"
                    ? { width: "fill" }
                    : { shrink: 1, minWidth: 0 })}
                  padding="sm"
                  radius="md"
                  background="raised"
                >
                  <Text truncate>{name}</Text>
                </Box>
                <Box width={96} padding="sm" radius="md" background="selected">
                  {kind}
                </Box>
              </Stack>
            ))}
          </Stack>
        ))}
      </Stack>
    </Frame>
  ),
};

/** Fill siblings divide free space by grow, within their own bounds. */
export const Ratio: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack direction="row" gap="sm">
        <Box width="fill" minWidth={140} padding="md" background="raised">
          1
        </Box>
        <Box width="fill" grow={2} padding="md" background="selected">
          2
        </Box>
      </Stack>
    </Frame>
  ),
};

/** Lines and items have separate gaps. */
export const WrappingTags: Story = {
  render: function Tags({ width }) {
    const [tags, setTags] = useState([
      "Design",
      "Engineering",
      "Documentation",
      "Research",
      "Accessibility",
      "Release management",
    ]);
    return (
      <Frame width={width}>
        <Stack gap="md">
          <Stack direction="row" wrap rowGap={12} columnGap={6} role="list">
            {tags.map((tag) => (
              <Box
                key={tag}
                role="listitem"
                paddingX="sm"
                paddingY="xs"
                radius="full"
                background="raised"
              >
                <Text size="sm">{tag}</Text>
              </Box>
            ))}
          </Stack>
          <Stack direction="row" gap="sm">
            <Button
              type="button"
              onClick={() => setTags([...tags, `Tag ${tags.length + 1}`])}
            >
              Add tag
            </Button>
            <Button type="button" onClick={() => setTags(tags.slice(0, -1))}>
              Remove tag
            </Button>
          </Stack>
        </Stack>
      </Frame>
    );
  },
};

/** The same children become a column below 480px and keep their state. */
export const DirectionBelow: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack
        direction="row"
        align="center"
        gap="md"
        below={[
          { width: 480, direction: "column", gap: "sm", align: "stretch" },
          { width: 340, gap: "xs" },
        ]}
        data-testid="stack"
      >
        <Text width="fill">Notify the team when a review is requested</Text>
        <Box width="fill">
          <FormField label="Channel" htmlFor="stack-channel">
            <input id="stack-channel" defaultValue="#design" />
          </FormField>
        </Box>
      </Stack>
    </Frame>
  ),
};

/** One child overrides the cross-axis alignment without a wrapper. */
export const AlignSelf: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack direction="row" height={120} gap="sm" background="surface">
        <Box padding="sm" background="raised">
          Stretch
        </Box>
        <Box padding="sm" background="raised" alignSelf="center">
          Center
        </Box>
        <Spacer />
        <Box padding="sm" background="raised" alignSelf="end">
          End
        </Box>
      </Stack>
    </Frame>
  ),
};
