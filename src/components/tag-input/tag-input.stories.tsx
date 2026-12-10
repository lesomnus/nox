import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Form, FormField, TagInput } from "@lesomnus/nox";

const meta = {
  title: "Components/TagInput",
  component: TagInput,
  tags: ["autodocs"],
  args: {
    label: "Tags",
    value: [
      { kind: "tag", value: "Design" },
      { kind: "tag", value: "Frontend" },
    ],
    disabled: false,
    onChange: () => {},
  },
  parameters: {
    docs: {
      description: {
        component:
          "Tags and draft text share one editable line. Commas and Enter turn text into tags. Use the arrow keys to move between tags, Backspace to remove them, and Shift or a mouse drag to select and copy them.",
      },
    },
  },
  render: function Interactive(args) {
    const [value, setValue] = useState(args.value);
    return (
      <div style={{ width: "min(440px, 85vw)" }}>
        <Form columns={1}>
          <FormField label={args.label}>
            <TagInput
              {...args}
              value={value}
              onChange={(next) => {
                setValue(next);
                args.onChange(next);
              }}
            />
          </FormField>
        </Form>
      </div>
    );
  },
} satisfies Meta<typeof TagInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
