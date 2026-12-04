import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Form, SearchChoice } from "@lesomnus/nox";

const meta = {
  title: "Components/SearchChoice",
  component: SearchChoice,
  tags: ["autodocs"],
  args: {
    label: "Member",
    placeholder: "Select a member",
    historyKey: "nox.story.search-choice",
    value: "",
    onChange: () => {},
    options: [
      {
        value: "38cb1905-5e60-47d7-b709-4ae71575c436",
        label: "Mina Park",
        searchText: "mina 38cb1905-5e60-47d7-b709-4ae71575c436",
      },
      {
        value: "7064bc09-3474-4d02-9ce7-384c8eb082ba",
        label: "Alex Martin",
        searchText: "alexm 7064bc09-3474-4d02-9ce7-384c8eb082ba",
      },
    ],
  },
  render: function MemberPicker(args) {
    const [value, setValue] = useState(args.value);
    return (
      <Form columns={1} style={{ width: 320 }}>
        <SearchChoice {...args} value={value} onChange={setValue} />
      </Form>
    );
  },
} satisfies Meta<typeof SearchChoice>;

export default meta;
export const LocalOptions: StoryObj<typeof meta> = {};
