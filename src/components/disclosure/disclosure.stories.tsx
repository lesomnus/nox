import type { Meta, StoryObj } from "@storybook/react-vite";
import { Disclosure, Stack, Text } from "@lesomnus/nox";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/Disclosure",
  args: { width: 480 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

export const Default: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="lg">
        <Disclosure
          summary={
            <Text variant="caption">
              What is registered now, counted by its state.
            </Text>
          }
          label="Details"
          openLabel="Less"
        >
          <Text variant="caption">
            Items that were thrown away are not counted.
          </Text>
        </Disclosure>
        <Disclosure defaultOpen>
          <Text>There is no summary here, and it starts open.</Text>
        </Disclosure>
      </Stack>
    </Frame>
  ),
};
