import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Badge,
  Button,
  ButtonAnchor,
  Icon,
  PageHeader,
  RelativeTime,
  Tabs,
} from "@lesomnus/nox";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/PageHeader",
  args: { width: 800 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
  parameters: { fullWidth: true },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

const actions = (
  <>
    <Button type="button" variant="outline">
      Export
    </Button>
    <Button type="button" variant="solid">
      Change plan
    </Button>
  </>
);

/** The actions go below the text when the header itself is narrow. */
export const Default: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <PageHeader
        title="Billing"
        description="Plans, invoices and the address on them."
        actions={actions}
      />
    </Frame>
  ),
};

/** Every part, with a title that takes several lines. */
export const Parts: Story = {
  render: function Parts({ width }) {
    const [tab, setTab] = useState("overview");
    return (
      <Frame width={width}>
        <PageHeader
          breadcrumb={
            <nav aria-label="Breadcrumb">
              <a href="#projects" style={{ color: "inherit" }}>
                Projects
              </a>{" "}
              / Lighthouse
            </nav>
          }
          leading={
            <ButtonAnchor
              href="#projects"
              iconOnly
              aria-label="Back to projects"
            >
              <Icon name="back" />
            </ButtonAnchor>
          }
          title="The winter storms and the long nights at the northern coast"
          description="A film in four parts, one per season."
          actions={actions}
          metadata={
            <>
              <Badge tone="info">In review</Badge>
              <span>Lin Wu</span>
              <RelativeTime value="2026-01-01T09:00:00Z" />
            </>
          }
          tabs={
            <Tabs
              aria-label="Project"
              value={tab}
              onValueChange={setTab}
              items={[
                { id: "overview", label: "Overview" },
                { id: "files", label: "Files" },
                { id: "activity", label: "Activity" },
              ]}
            />
          }
        />
      </Frame>
    );
  },
};

export const TitleOnly: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <PageHeader title="Team" titleAs="h2" />
    </Frame>
  ),
};
