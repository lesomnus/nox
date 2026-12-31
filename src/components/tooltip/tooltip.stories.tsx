import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, Icon, Stack, Tooltip } from "@lesomnus/nox";

const meta = {
  title: "Components/Tooltip",
  component: Tooltip,
  args: { content: "Copy the link", children: null },
} satisfies Meta<typeof Tooltip>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: (args) => (
    <Stack direction="row" gap="sm" padding="xl">
      <Tooltip {...args}>
        <Button iconOnly variant="outline" aria-label="Copy">
          <Icon name="link" />
        </Button>
      </Tooltip>
      <Button variant="outline">Something else</Button>
    </Stack>
  ),
};
