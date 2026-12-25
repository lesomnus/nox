import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Box,
  Button,
  Container,
  Divider,
  Icon,
  Stack,
  Text,
  type IconName,
} from "../../index";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Primitives/Box, Container, Divider and Icon",
  args: { width: 480 },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

export const Surfaces: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="md">
        <Box>A plain region</Box>
        <Box padding="md" radius="lg" background="surface">
          Tokens
        </Box>
        <Box
          paddingX={24}
          paddingY="xs"
          radius={2}
          border="line-strong"
          maxWidth={240}
          color="muted"
        >
          Raw values
        </Box>
      </Stack>
    </Frame>
  ),
};

/** Content stops at 480px. Gutters shrink with the parent, not the viewport. */
export const BoundedContent: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Box background="surface">
        <Container maxWidth={480} paddingY="md" data-testid="container">
          <Box padding="md" background="raised" data-testid="content">
            Content
          </Box>
        </Container>
      </Box>
    </Frame>
  ),
};

export const Dividers: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="md">
        <Text>Overview</Text>
        <Divider />
        <Stack direction="row" gap="md">
          <Text>Draft</Text>
          <Divider vertical decorative color="line-strong" />
          <Text>Published</Text>
        </Stack>
      </Stack>
    </Frame>
  ),
};

const names: IconName[] = ["add", "edit", "erase", "search", "filter", "more"];
/** An icon-only button names its action. The icon itself stays decorative. */
export const Icons: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack direction="row" align="center" gap="md" wrap>
        {names.map((name) => (
          <Icon key={name} name={name} />
        ))}
        <Icon name="confirm" size="lg" color="success" label="Approved" />
        <Button type="button" aria-label="Add project">
          <Icon name="add" />
        </Button>
      </Stack>
    </Frame>
  ),
};
