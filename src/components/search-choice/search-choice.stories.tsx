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
/** The server searches from two letters on. Until then the menu says so. */
export const RemoteWithHint: StoryObj<typeof meta> = {
  args: { hint: "Who gets the messages about it", historyKey: undefined },
  render: function RemoteWithHint(args) {
    const [value, setValue] = useState(args.value);
    const [query, setQuery] = useState("");
    const short = query.trim().length < 2;
    return (
      <Form columns={1} style={{ width: 320 }}>
        <SearchChoice
          {...args}
          value={value}
          onChange={setValue}
          search={{
            results: short
              ? []
              : args.options.filter((option) =>
                  option.label.toLowerCase().includes(query.toLowerCase()),
                ),
            onQueryChange: setQuery,
            hint: short ? "Type at least 2 letters." : undefined,
          }}
        />
      </Form>
    );
  },
};
