import type { Meta, StoryObj } from "@storybook/react-vite";
import { Pagination, Stack, type PaginationProps } from "@lesomnus/nox";
import { useState } from "react";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/Pagination",
  args: { width: 480 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

function Pages({
  first = 1,
  ...props
}: Omit<PaginationProps, "page" | "onPageChange"> & { first?: number }) {
  const [page, setPage] = useState(first);
  return <Pagination {...props} page={page} onPageChange={setPage} />;
}

/** The app keeps 0 for the first page, and the texts say 1. */
export const ZeroBased: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Pages pages={3} first={0} zeroBased numbers />
    </Frame>
  ),
};

export const Default: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Pages pages={3} />
    </Frame>
  ),
};

export const Numbers: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="lg">
        <Pages aria-label="Few" pages={5} numbers />
        <Pages aria-label="Many" pages={24} first={12} numbers />
      </Stack>
    </Frame>
  ),
};

/** For a list whose end nobody knows, and with other texts. */
export const Parts: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="lg">
        <Pages aria-label="Open end" hasNext first={4} />
        <Pages
          aria-label="Days"
          pages={7}
          first={7}
          previousLabel="Earlier"
          nextLabel="Later"
        />
        <Pages aria-label="Waiting" pages={7} first={3} disabled />
      </Stack>
    </Frame>
  ),
};
