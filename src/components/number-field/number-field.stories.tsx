import type { Meta, StoryObj } from "@storybook/react-vite";
import { FormField, Grid, NumberField, Stack } from "@lesomnus/nox";
import { useState } from "react";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/NumberField",
  args: { width: 480 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

export const Default: Story = {
  render: function Default({ width }) {
    const [quantity, setQuantity] = useState("3");
    return (
      <Frame width={width}>
        <Stack gap="md">
          <NumberField
            label="Quantity"
            hint={`The app has “${quantity}”.`}
            min={1}
            max={5}
            required
            stepper
            value={quantity}
            onValueChange={setQuantity}
          />
          <Grid columns={2} gap="sm">
            <FormField label="Name">
              <input defaultValue="Laptop" />
            </FormField>
            <NumberField
              label="Weight"
              unit="kg"
              step={0.1}
              defaultValue={1.4}
            />
          </Grid>
          <NumberField
            label="Keep for"
            unit="days"
            stepper
            defaultValue={0}
            error="Enter at least one day."
          />
          <NumberField
            label="Limit"
            unit="GB"
            stepper
            disabled
            defaultValue={50}
          />
        </Stack>
      </Frame>
    );
  },
};
