import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
  TableColumnFilter,
} from "@lesomnus/nox";

const meta = {
  title: "Components/TableColumnFilter",
  tags: ["autodocs"],
} satisfies Meta;
export default meta;
const owners = [
  { label: "Alex Kim", value: "alex" },
  { label: "Sam Lee", value: "sam" },
  { label: "Taylor Fox", value: "taylor", disabled: true },
];
function Owners() {
  const [owner, setOwner] = useState("");
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>
            <TableColumnFilter
              label="Owner"
              value={owner}
              options={owners}
              onChange={setOwner}
            />
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {owners
          .filter((item) => !owner || item.value === owner)
          .map((item) => (
            <TableRow key={item.value}>
              <TableCell>{item.label}</TableCell>
            </TableRow>
          ))}
      </TableBody>
    </Table>
  );
}
export const Local: StoryObj<typeof meta> = { render: () => <Owners /> };
