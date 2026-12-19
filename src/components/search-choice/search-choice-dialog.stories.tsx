import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, SearchChoiceDialog } from "@lesomnus/nox";

const meta = { title: "Components/SearchChoiceDialog" } satisfies Meta;
export default meta;

const people = [
  { value: "10", label: "Mina Park", searchText: "mina", disabled: true },
  { value: "11", label: "Alex Martin", searchText: "alexm" },
  ...Array.from({ length: 15 }, (_, i) => ({
    value: String(i + 20),
    label: "Member " + (i + 1),
  })),
];

function Example() {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("");
  return (
    <>
      <Button onClick={() => setOpen(true)}>Add member</Button>
      <p>{selected}</p>
      <SearchChoiceDialog
        open={open}
        title="Add member"
        label="Member"
        options={people}
        historyKey="nox.example.members"
        onClose={() => setOpen(false)}
        onChoose={(person) => setSelected(person.label)}
      />
    </>
  );
}
export const Members: StoryObj<typeof meta> = { render: () => <Example /> };
