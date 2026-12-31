import type { Meta, StoryObj } from "@storybook/react-vite";
import { Breadcrumb, Breadcrumbs, PageHeader, Stack } from "@lesomnus/nox";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/Breadcrumbs",
  args: { width: 480 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

export const Default: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Breadcrumbs>
        <Breadcrumb href="#projects">Projects</Breadcrumb>
        <Breadcrumb href="#website">Website</Breadcrumb>
        <Breadcrumb>Members</Breadcrumb>
      </Breadcrumbs>
    </Frame>
  ),
};

/** The title says where one is, so the links are only those above it. */
export const InPageHeader: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="xl">
        <PageHeader
          breadcrumb={
            <Breadcrumbs>
              <Breadcrumb href="#assets">Assets</Breadcrumb>
            </Breadcrumbs>
          }
          title="Laptop 14 inch"
        />
        <Breadcrumbs aria-label="Long names">
          <Breadcrumb href="#building">Headquarters, north building</Breadcrumb>
          <Breadcrumb href="#floor">
            Third floor with the workshop, the laboratory and the storage rooms
          </Breadcrumb>
          <Breadcrumb href="#room">Room 312</Breadcrumb>
          <Breadcrumb>Rack 4</Breadcrumb>
        </Breadcrumbs>
      </Stack>
    </Frame>
  ),
};
