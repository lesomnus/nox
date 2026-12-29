import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Button,
  CheckboxField,
  FormField,
  Stack,
  SwitchField,
} from "@lesomnus/nox";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/ControlField",
  args: { width: 420 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

/** The text is in line with the label of a field above it. */
export const Switches: Story = {
  render: function Switches({ width }) {
    const [on, setOn] = useState<Record<string, boolean>>({ mentions: true });
    const field = (name: string) => ({
      checked: !!on[name],
      onChange: (checked: boolean) => setOn({ ...on, [name]: checked }),
    });
    return (
      <Frame width={width}>
        <Stack gap="sm" padding="lg" radius="lg" background="surface">
          <FormField label="Email">
            <input type="email" defaultValue="mina@example.com" />
          </FormField>
          <SwitchField
            label="Mentions and replies"
            description="When somebody mentions you or answers your comment."
            {...field("mentions")}
          />
          <SwitchField label="Weekly summary" {...field("weekly")} />
          <SwitchField
            label="Security alerts"
            description="Always sent."
            disabled
            checked
            onChange={() => {}}
          />
          <SwitchField
            label="Two-step sign-in"
            pending
            variant="compact"
            {...field("two")}
          />
        </Stack>
      </Frame>
    );
  },
};

/** The box is before the text, and the form sends its name and value. */
export const Checkboxes: Story = {
  render: function Checkboxes({ width }) {
    const [sent, setSent] = useState("");
    return (
      <Frame width={width}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            setSent(new URLSearchParams([...data] as string[][]).toString());
          }}
        >
          <Stack gap="xs" padding="lg" radius="lg" background="surface">
            <CheckboxField
              name="terms"
              value="yes"
              required
              label={
                <>
                  I have read the <a href="#terms">terms of service</a> and
                  agree to them
                </>
              }
            />
            <CheckboxField
              name="topic"
              value="design"
              defaultChecked
              label="Design"
              description="Articles about interfaces, about twice a month."
            />
            <CheckboxField label="Everything" indeterminate />
            <CheckboxField
              label="Not in your plan"
              description="Ask the owner of the workspace."
              disabled
            />
            <Button type="submit" variant="solid">
              Send
            </Button>
            <output>{sent}</output>
          </Stack>
        </form>
      </Frame>
    );
  },
};
