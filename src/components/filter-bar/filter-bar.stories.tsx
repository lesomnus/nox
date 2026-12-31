import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, FilterBar, FormField, ValueMenu } from "@lesomnus/nox";
import { useState } from "react";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/FilterBar",
  args: { width: 880 },
  argTypes: { width: { control: { type: "range", min: 280, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

function Filters({ width }: { width: number }) {
  const [state, setState] = useState("in-use");
  const [place, setPlace] = useState("");
  return (
    <Frame width={width}>
      <FilterBar
        active={[state, place].filter(Boolean).length}
        search={
          <FormField label="Search">
            <input type="search" placeholder="Name, tag, serial" />
          </FormField>
        }
      >
        <FormField label="State">
          <select value={state} onChange={(e) => setState(e.target.value)}>
            <option value="">Every state</option>
            <option value="in-use">In use</option>
          </select>
        </FormField>
        <FormField label="Place">
          <select value={place} onChange={(e) => setPlace(e.target.value)}>
            <option value="">Every place</option>
            <option value="hq">Headquarters</option>
          </select>
        </FormField>
      </FilterBar>
    </Frame>
  );
}

export const Default: Story = { render: (args) => <Filters {...args} /> };
export const Narrow: Story = { ...Default, args: { width: 336 } };

/** Four menus beside a search stay in one row, and a button is beside the one for the filters. */
export const Menus: Story = {
  args: { width: 1200 },
  render: ({ width }) => (
    <Frame width={width}>
      <FilterBar
        collapseAt={760}
        search={
          <FormField label="Search">
            <input type="search" />
          </FormField>
        }
      >
        {["Kind", "State", "Type", "Place"].map((label) => (
          <FormField key={label} label={label}>
            <ValueMenu
              label={label}
              value=""
              options={[{ value: "", label: "All" }]}
              choose={() => {}}
            />
          </FormField>
        ))}
      </FilterBar>
    </Frame>
  ),
};
export const WithActions: Story = {
  args: { width: 336 },
  render: ({ width }) => (
    <Frame width={width}>
      <FilterBar actions={<Button variant="outline">Read again</Button>}>
        <FormField label="State">
          <select>
            <option>Every state</option>
          </select>
        </FormField>
      </FilterBar>
    </Frame>
  ),
};
