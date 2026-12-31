import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  DateField,
  DateTimeField,
  FormField,
  Grid,
  Stack,
  TimeField,
} from "@lesomnus/nox";
import { useState } from "react";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/DateField",
  args: { width: 480 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

export const Default: Story = {
  render: function Default({ width }) {
    const [start, setStart] = useState("2026-03-09T14:30");
    return (
      <Frame width={width}>
        <Stack gap="md">
          <Grid columns={2} gap="sm" below={{ width: 360, columns: 1 }}>
            <FormField label="Name">
              <input defaultValue="Review" />
            </FormField>
            <DateField label="Day" defaultValue="2026-03-09" min="2026-01-01" />
            <TimeField label="From" defaultValue="09:00" step={1800} />
            <DateField label="Until" />
          </Grid>
          <DateTimeField
            label="Start"
            hint={`The app has “${start}”.`}
            required
            value={start}
            onValueChange={setStart}
          />
          <DateTimeField
            label="End"
            error="The end is before the start."
            defaultValue="2026-03-08T10:00"
          />
          <DateField label="Created" disabled defaultValue="2026-02-01" />
        </Stack>
      </Frame>
    );
  },
};
