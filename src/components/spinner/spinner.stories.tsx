import type { Meta, StoryObj } from "@storybook/react-vite";
import { Spinner, Stack } from "@lesomnus/nox";

const meta = {
  title: "Components/Spinner",
  component: Spinner,
} satisfies Meta<typeof Spinner>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { children: "Loading…" } };

/** Alone it has a name for a screen reader, and it is as large as the text. */
export const Sizes: Story = {
  render: () => (
    <Stack direction="row" gap="lg" align="center">
      <Spinner style={{ fontSize: 12 }} />
      <Spinner />
      <Spinner style={{ fontSize: 32 }} />
    </Stack>
  ),
};
