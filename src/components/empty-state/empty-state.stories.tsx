import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, EmptyState, Icon, ResourceTable, Stack } from "@lesomnus/nox";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/EmptyState",
  args: { width: 520 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

export const Default: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack background="surface" radius="lg">
        <EmptyState
          icon={<Icon name="search" size={28} />}
          title="No members found"
          titleAs="h2"
          description="Try another name, or remove the filters to see everybody in the workspace."
          actions={
            <>
              <Button type="button" variant="outline">
                Clear filters
              </Button>
              <Button type="button" variant="solid">
                Invite a member
              </Button>
            </>
          }
        />
      </Stack>
    </Frame>
  ),
};

/** Only a title, and the compact size. */
export const Compact: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="md">
        <Stack background="surface" radius="lg">
          <EmptyState size="compact" title="No comments yet" />
        </Stack>
        <Stack background="surface" radius="lg">
          <EmptyState
            size="compact"
            title="No comments yet"
            description="Be the first to say something."
            actions={
              <Button type="button" variant="outline">
                Write a comment
              </Button>
            }
          />
        </Stack>
      </Stack>
    </Frame>
  ),
};

/** `empty` of a ResourceTable takes one as well. */
export const InTable: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack height={280}>
        <ResourceTable
          label="Projects"
          columns={[
            { key: "name", header: "Name", width: 160, grow: true },
            { key: "owner", header: "Owner", width: 80 },
          ]}
          empty={
            <EmptyState
              size="compact"
              title="No projects"
              description="Projects that you can open are listed here."
            />
          }
        />
      </Stack>
    </Frame>
  ),
};
