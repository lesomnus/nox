import { Layer, LayerItem, AspectRatio, Image } from "../index";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Button,
  Divider,
  Grid,
  GridItem,
  Spacer,
  Stack,
  Text,
  Box,
} from "../index";

const meta = { title: "Layout/Primitives", component: Stack } satisfies Meta<
  typeof Stack
>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Responsive: Story = {
  args: {
    direction: "column",
    gap: "lg",
    padding: "lg",
    width: 540,
    radius: 16,
    background: "var(--ui-shade-24)",
  },
  render: (args) => (
    <Stack {...args}>
      <Stack direction="row" align="center" gap="sm">
        <Text as="h2" variant="heading" truncate>
          Project settings
        </Text>
        <Spacer />
        <Button type="button">Save</Button>
      </Stack>
      <Divider />
      <Grid columns={2} below={{ width: 480, columns: 1 }} gap="md">
        <GridItem>
          <Text variant="muted">Display name</Text>
        </GridItem>
        <GridItem>
          <Text variant="mono">example</Text>
        </GridItem>
      </Grid>
      <Stack direction="row" wrap gap="sm">
        {["Design", "Engineering", "Documentation", "Research"].map((label) => (
          <Box
            key={label}
            radius={8}
            padding="sm"
            background="var(--ui-shade-40)"
          >
            {label}
          </Box>
        ))}
      </Stack>
    </Stack>
  ),
};

export const Overlay: Story = {
  render: () => (
    <Stack width={360} gap="lg">
      <Layer radius={16} overflow="hidden">
        <AspectRatio ratio="16 / 9">
          <Image
            alt="A violet gradient"
            width="100%"
            height="100%"
            src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='320' height='180'%3E%3ClinearGradient id='a'%3E%3Cstop stop-color='%237c67bc'/%3E%3Cstop offset='1' stop-color='%23362a65'/%3E%3C/linearGradient%3E%3Crect width='320' height='180' fill='url(%23a)'/%3E%3C/svg%3E"
          />
        </AspectRatio>
        <LayerItem
          anchor="bottom-right"
          x={12}
          y={12}
          padding="sm"
          radius={8}
          background="var(--ui-shade-24)"
        >
          Draft
        </LayerItem>
      </Layer>
      <Grid columns="1fr 2fr" gap="sm">
        <Text>Owner</Text>
        <Text>Lin Park</Text>
      </Grid>
    </Stack>
  ),
};
