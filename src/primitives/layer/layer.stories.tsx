import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  AspectRatio,
  Box,
  Image,
  Layer,
  LayerItem,
  Stack,
  Text,
  type LayerAnchor,
} from "../../index";
import { Frame, photo } from "../../stories/primitives/story-frame";

const meta = {
  title: "Primitives/Layer",
  args: { width: 360 },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

/** The photo sizes the layer and the badges follow its corners. */
export const BadgeOverPhoto: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="lg">
        <Layer radius="lg" overflow="hidden" data-testid="photo">
          <AspectRatio ratio="16 / 9">
            <Image
              alt="Mountains at dusk"
              src={photo}
              width="fill"
              height="fill"
            />
          </AspectRatio>
          <LayerItem
            anchor="bottom-right"
            x={12}
            y={12}
            paddingX="sm"
            paddingY="xs"
            radius="full"
            background="surface"
            data-testid="badge"
          >
            <Text size="sm">In review</Text>
          </LayerItem>
        </Layer>
        <Layer width="hug" data-testid="avatar">
          <Image
            alt="Lin Park"
            src={photo}
            width={64}
            height={64}
            radius="full"
          />
          <LayerItem
            anchor="bottom-right"
            width={16}
            height={16}
            radius="full"
            background="success"
            border="canvas"
            data-testid="status"
            role="img"
            aria-label="Online"
          />
        </Layer>
      </Stack>
    </Frame>
  ),
};

const anchors: LayerAnchor[] = [
  "top-left",
  "top",
  "top-right",
  "left",
  "center",
  "right",
  "bottom-left",
  "bottom",
  "bottom-right",
];
export const Anchors: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Layer background="surface" data-testid="layer">
        <Box height={200} />
        {anchors.map((anchor) => (
          <LayerItem
            key={anchor}
            anchor={anchor}
            padding="xs"
            background="raised"
            data-anchor={anchor}
          >
            <Text size="xs">{anchor}</Text>
          </LayerItem>
        ))}
      </Layer>
    </Frame>
  ),
};
