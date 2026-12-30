import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge, Box, Grid, Icon, Stack, Text } from "@lesomnus/nox";

const meta = {
  title: "Components/Badge",
  component: Badge,
  tags: ["autodocs"],
  args: { children: "In review" },
} satisfies Meta<typeof Badge>;
export default meta;
type Story = StoryObj<typeof meta>;

const tones = ["neutral", "info", "success", "warning", "danger"] as const;
const words = {
  neutral: "Draft",
  info: "In review",
  success: "Active",
  warning: "Past due",
  danger: "Failed",
};

export const Default: Story = {};
export const Tones: Story = {
  render: () => (
    <Stack gap="sm">
      <Stack direction="row" wrap gap="sm">
        {tones.map((tone) => (
          <Badge key={tone} tone={tone}>
            {words[tone]}
          </Badge>
        ))}
      </Stack>
      <Stack direction="row" wrap gap="sm">
        {tones.map((tone) => (
          <Badge key={tone} tone={tone} dot>
            {words[tone]}
          </Badge>
        ))}
      </Stack>
    </Stack>
  ),
};
export const Sizes: Story = {
  render: () => (
    <Stack direction="row" align="center" wrap gap="sm">
      {(["xs", "sm", "md"] as const).map((size) => (
        <Badge key={size} size={size} tone="success" dot>
          Online
        </Badge>
      ))}
      {(["xs", "sm", "md"] as const).map((size) => (
        <Badge
          key={size}
          size={size}
          tone="info"
          icon={<Icon name="confirm" />}
        >
          Verified
        </Badge>
      ))}
    </Stack>
  ),
};
/** It is opaque on every surface, and ends with an ellipsis when there is no room. */
export const Surfaces: Story = {
  render: () => (
    <Stack gap="xs">
      {(["canvas", "surface", "raised", "selected"] as const).map((color) => (
        <Stack
          key={color}
          direction="row"
          gap="sm"
          padding="sm"
          background={color}
        >
          {tones.map((tone) => (
            <Badge key={tone} tone={tone}>
              {words[tone]}
            </Badge>
          ))}
        </Stack>
      ))}
      <Box width={120} padding="sm" background="surface">
        <Badge tone="warning" dot>
          Waiting for the answer of the client
        </Badge>
      </Box>
    </Stack>
  ),
};

/** As wide as its word in every container, which can still place it. */
export const InContainers: Story = {
  render: () => (
    <Box width={320}>
      <Stack gap="md">
        <Text as="p">
          Invoice <Badge>Paid</Badge>
        </Text>
        <Stack>
          <Badge>Paid</Badge>
        </Stack>
        <Stack align="center">
          <Badge>Paid</Badge>
        </Stack>
        <Stack>
          <Badge style={{ inlineSize: "100%" }}>Paid</Badge>
        </Stack>
        <Grid columns={2}>
          <Badge>Paid</Badge>
        </Grid>
        <Stack direction="row" height={48} align="stretch">
          <Badge>Paid</Badge>
        </Stack>
      </Stack>
    </Box>
  ),
};
