import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Alert, Button, Icon, Stack } from "@lesomnus/nox";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/Alert",
  args: { width: 520 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

const messages = {
  info: ["A new version is ready", "Reload the page to get it."],
  success: ["Your changes are saved", "Everybody in the team sees them now."],
  warning: ["The trial ends in 3 days", "Choose a plan to keep your projects."],
  danger: ["The payment failed", "The bank rejected the card ending in 4242."],
} as const;

/** The icon and the color follow the tone. */
export const Tones: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="sm">
        {(["info", "success", "warning", "danger"] as const).map((tone) => (
          <Alert key={tone} tone={tone} title={messages[tone][0]}>
            {messages[tone][1]}
          </Alert>
        ))}
      </Stack>
    </Frame>
  ),
};

/** The buttons go below the text when there is no room beside it. */
export const Actions: Story = {
  render: function Actions({ width }) {
    const [open, setOpen] = useState(true);
    return (
      <Frame width={width}>
        {open ? (
          <Alert
            tone="danger"
            title="The payment failed"
            actions={
              <Button type="button" variant="outline">
                Update card
              </Button>
            }
            onDismiss={() => setOpen(false)}
          >
            The bank rejected the card ending in 4242.
          </Alert>
        ) : (
          <Button type="button" onClick={() => setOpen(true)}>
            Show again
          </Button>
        )}
      </Frame>
    );
  },
};

/** Only a title, only a text, another icon and none. */
export const Parts: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="sm">
        <Alert title="Read-only while the export runs" />
        <Alert tone="success" onDismiss={() => {}}>
          The invitation was sent to accounting-department@example.com.
        </Alert>
        <Alert tone="warning" icon={<Icon name="suspend" />} title="Paused">
          Nothing is synchronized until somebody continues.
        </Alert>
        <Alert tone="danger" icon={null}>
          Averyveryverylongidentifierwithoutanyspacesthatdoesnotfitintooneline_0123456789
        </Alert>
      </Stack>
    </Frame>
  ),
};
