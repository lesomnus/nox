import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Badge,
  Button,
  Grid,
  Icon,
  MediaCard,
  RelativeTime,
  Text,
} from "@lesomnus/nox";
import { Frame, photo } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/MediaCard",
  args: { width: 640 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
  parameters: { fullWidth: true },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

const columns = "repeat(auto-fill, minmax(min(100%, 240px), 1fr))";
const long =
  "The winter storms and the long nights at the northern coast, told by the keeper of the lighthouse";

/** The whole card is a link or a button, and the buttons on it work on their own. */
export const Pressable: Story = {
  render: function Pressable({ width }) {
    const [log, setLog] = useState("");
    return (
      <Frame width={width}>
        <Grid columns={columns} gap="md">
          <MediaCard
            href="#winter"
            onClick={() => setLog("link")}
            src={photo}
            title={long}
            description="A film in four parts, one per season."
            metadata={
              <>
                <span>12 min</span>
                <RelativeTime value="2026-01-01T09:00:00Z" />
              </>
            }
            topStart={<Badge tone="info">In review</Badge>}
            topEnd={<Badge>4K</Badge>}
            center={
              <Button
                type="button"
                variant="solid"
                iconOnly
                aria-label="Play"
                onClick={() => setLog("play")}
              >
                <Icon name="play" />
              </Button>
            }
            actions={
              <Button
                type="button"
                variant="outline"
                onClick={() => setLog("share")}
              >
                Share
              </Button>
            }
          />
          <MediaCard
            onClick={() => setLog("button")}
            src={photo}
            title="Harbor"
            metadata="3 min"
          />
          <MediaCard
            onClick={() => setLog("disabled")}
            disabled
            src={photo}
            title="Not in your plan"
          />
        </Grid>
        <Text role="status">{log}</Text>
      </Frame>
    );
  },
};

/** No picture, one that cannot be loaded, one that takes its time, and other media. */
export const Media: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Grid columns={columns} gap="md">
        <MediaCard title="Without a picture" />
        <MediaCard
          title="Failed"
          src="data:image/png;base64,AAAA"
          alt="The lighthouse in the evening"
        />
        <MediaCard
          title="Loading"
          src="/never-answers.png"
          topStart={<Badge>New</Badge>}
        />
        <MediaCard
          title="A video, square"
          ratio={1}
          media={<video controls aria-label="The harbor" />}
        />
      </Grid>
    </Frame>
  ),
};
