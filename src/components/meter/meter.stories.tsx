import type { Meta, StoryObj } from "@storybook/react-vite";
import { BarList, Meter, Section, SectionHeading, Stack } from "@lesomnus/nox";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/Meter",
  args: { width: 480 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

/** How much there is of an amount that is known. */
export const Default: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="lg">
        <Meter label="Storage" value={42.5} valueText="42.5 of 100 GB" />
        <Meter
          label="Seats"
          value={23}
          max={25}
          valueText="23 of 25"
          tone="warning"
          description="Two more people can join before the plan has to change."
        />
        <Meter label="Requests" value={1200} max={1000} tone="danger" />
        <Meter label="Errors" value={0} />
      </Stack>
    </Frame>
  ),
};

/** Amounts of the same kind, each next to its name. */
export const Bars: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="lg">
        <Section>
          <SectionHeading title="Assets by type" />
          <BarList
            aria-label="Assets by type"
            items={[
              { label: "Laptop", value: 1284, href: "#laptop" },
              { label: "Monitor", value: 640, href: "#monitor" },
              { label: "Docking station with a long name", value: 212 },
              { label: "Phone", value: 9 },
              { label: "Projector", value: 0 },
            ]}
          />
        </Section>
        <BarList
          aria-label="Share"
          max={100}
          items={[
            { label: "In use", value: 72, valueText: "72%", tone: "success" },
            { label: "In repair", value: 8, valueText: "8%", tone: "warning" },
            { label: "Lost", value: 2, valueText: "2%", tone: "danger" },
          ]}
        />
      </Stack>
    </Frame>
  ),
};
