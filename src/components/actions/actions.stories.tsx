import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Actions,
  PageHeader,
  Section,
  SectionHeading,
  Stack,
  type ActionItem,
} from "@lesomnus/nox";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/Actions",
  args: { width: 720 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

function Example({ width }: { width: number }) {
  const [last, setLast] = useState("None");
  const items: ActionItem[] = [
    { label: "Move", variant: "solid" },
    { label: "Edit details" },
    { label: "Lend to someone" },
    { label: "Print a label", href: "#label" },
    { label: "Connect to a kit", disabled: true },
    { label: "Delete", danger: true },
  ].map(
    (item) => ({ ...item, onClick: () => setLast(item.label) }) as ActionItem,
  );
  return (
    <Frame width={width}>
      <Stack gap="md">
        <Actions items={items} aria-label="Asset" />
        <output aria-label="Last action">{last}</output>
      </Stack>
    </Frame>
  );
}
export const Default: Story = { render: (args) => <Example {...args} /> };
export const Narrow: Story = { ...Default, args: { width: 320 } };
/** In a header it takes the room that the title leaves, and in a Section all of it. */
export const InPlaces: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="lg">
        <PageHeader
          title="NB-052"
          description="A spare laptop"
          actions={
            <Actions
              items={[
                { label: "Edit details" },
                { label: "Lend" },
                { label: "Archive", menu: true },
                { label: "Move", variant: "solid" },
              ]}
            />
          }
        />
        <Section>
          <SectionHeading title="Label" />
          <Actions
            size="compact"
            items={[
              { label: "Print a label" },
              { label: "Connect a label" },
              { label: "Remove", danger: true },
            ]}
          />
        </Section>
      </Stack>
    </Frame>
  ),
};
