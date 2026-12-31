import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  DateTime,
  DescriptionList,
  DescriptionListRoot,
  DescriptionListRow,
  DescriptionListTerm,
  DescriptionListDetails,
  FieldLabel,
  EditableValue,
  IdentifierValue,
} from "@lesomnus/nox";
import { useState } from "react";

const meta = {
  title: "Components/DescriptionList",
  component: DescriptionList,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div style={{ width: "min(480px, 85vw)" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    rows: [
      {
        label: "ID",
        value: <IdentifierValue value="1a2b3c4d-5e6f-7788-9900-aabbccddeeff" />,
      },
      { label: "Name", value: "Example workspace" },
      { label: "Created", value: <DateTime value="2026-10-20T02:38:19Z" /> },
      {
        label: "Status",
        value: "Ready",
        description: "The workspace is available for use.",
      },
      { label: "Count", value: 0 },
      { label: "Description", value: undefined },
    ],
  },
} satisfies Meta<typeof DescriptionList>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const SingleColumn: Story = { args: { columns: 1 } };
export const Editable: Story = {
  render: function Example() {
    const [name, setName] = useState("My workspace");
    return (
      <DescriptionList
        rows={[
          {
            label: "Name",
            value: (
              <EditableValue
                label="Name"
                value={name}
                save={async (value) => setName(value)}
              />
            ),
          },
          { label: "State", value: "Ready" },
        ]}
      />
    );
  },
};

export const Composed: Story = {
  render: function Example() {
    const [name, setName] = useState("My workspace");
    return (
      <DescriptionListRoot columns={1} aria-label="Workspace details">
        <DescriptionListRow>
          <DescriptionListTerm>
            <FieldLabel label="Name" description="Visible workspace name" />
          </DescriptionListTerm>
          <DescriptionListDetails>
            <EditableValue
              label="Name"
              value={name}
              save={async (value) => setName(value)}
            />
          </DescriptionListDetails>
        </DescriptionListRow>
        <DescriptionListRow>
          <DescriptionListTerm>Maintainers</DescriptionListTerm>
          <DescriptionListDetails>Alice</DescriptionListDetails>
          <DescriptionListDetails>Bob</DescriptionListDetails>
        </DescriptionListRow>
        <DescriptionListRow>
          <DescriptionListTerm>
            <strong>Custom label</strong>
          </DescriptionListTerm>
          <DescriptionListDetails>Caller-owned content</DescriptionListDetails>
        </DescriptionListRow>
      </DescriptionListRoot>
    );
  },
};

export const WeightedColumns: Story = {
  args: {
    columns: [1, 2],
    rows: [
      { label: "Alias", value: "example" },
      {
        label: "Description",
        value: "A wider text field.",
        labelDetail: "Saved",
      },
      {
        label: "Notes",
        value: "A field spanning the full width.",
        fullWidth: true,
      },
    ],
  },
};
/** One column while the list is 320px wide or narrower. */
export const Collapsed: Story = {
  args: { columns: 2, collapseAt: 320 },
  decorators: [
    (Story) => (
      <div data-frame="" style={{ width: 320 }}>
        <Story />
      </div>
    ),
  ],
};
/** A label can be an element, and a value can ask for the monospace font. */
export const LabelsAndFonts: Story = {
  args: {
    rows: [
      {
        id: "place",
        label: (
          <>
            Place <em>today</em>
          </>
        ),
        value: "Head office",
        description: "Where it was seen last.",
      },
      { label: "Serial", value: "SN31000000", mono: true },
    ],
  },
};
