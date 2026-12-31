import { useRef, useState, type ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ResourceLink,
  ResourceTable,
  TableCell,
  TableRow,
} from "@lesomnus/nox";

/**
 * Pages for `e2e/effects-cost.spec.ts`, which compares what a browser without a
 * GPU spends on Nox and on the same page in plain HTML.
 */
const meta = {
  title: "Tests/Effects cost",
  parameters: { layout: "fullscreen", fullWidth: true },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const rows = Array.from({ length: 200 }, (_, index) => index);

const Page = ({ children }: { children: ReactNode }) => (
  <div style={{ padding: 24, minHeight: "100vh", boxSizing: "border-box" }}>
    {children}
    {Array.from({ length: 30 }, (_, line) => (
      <p key={line}>Line {line} of a page with some text behind the dialog.</p>
    ))}
  </div>
);

export const PlainDialog: Story = {
  render: function PlainDialog() {
    const dialog = useRef<HTMLDialogElement>(null);
    return (
      <Page>
        <button onClick={() => dialog.current!.showModal()}>Open</button>
        <dialog ref={dialog} style={{ width: 480 }}>
          <h2>Assign the laptop</h2>
          <p>It goes to another person.</p>
          <button onClick={() => dialog.current!.close()}>Close</button>
        </dialog>
      </Page>
    );
  },
};

export const NoxDialog: Story = {
  render: function NoxDialog() {
    const [open, setOpen] = useState(false);
    return (
      <Page>
        <Button onClick={() => setOpen(true)}>Open</Button>
        <Dialog open={open} onClose={() => setOpen(false)}>
          <DialogHeader>
            <DialogTitle>Assign the laptop</DialogTitle>
          </DialogHeader>
          <DialogBody>It goes to another person.</DialogBody>
          <DialogFooter>
            <Button onClick={() => setOpen(false)}>Close</Button>
          </DialogFooter>
        </Dialog>
      </Page>
    );
  },
};

export const PlainPress: Story = {
  render: () => (
    <Page>
      <button>Press</button>
    </Page>
  ),
};

export const NoxPress: Story = {
  render: () => (
    <Page>
      <Button>Press</Button>
    </Page>
  ),
};

function Shown({ children }: { children: ReactNode }) {
  const [shown, show] = useState(false);
  return shown ? children : <button onClick={() => show(true)}>Show</button>;
}

export const PlainTable: Story = {
  render: () => (
    <Shown>
      <div style={{ height: "100vh", overflow: "auto" }}>
        <table style={{ width: "100%" }}>
          <thead>
            <tr>
              <th>Name</th>
              <th>State</th>
              <th>Place</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row}>
                <td>
                  <a href={`#${row}`}>Laptop {row}</a>
                </td>
                <td>
                  <span>In use</span>
                </td>
                <td>Third floor</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Shown>
  ),
};

export const NoxTable: Story = {
  render: () => (
    <Shown>
      <div style={{ height: "100vh" }}>
        <ResourceTable
          label="Assets"
          columns={[
            { key: "name", header: "Name", width: 240, grow: true },
            { key: "state", header: "State", width: 120 },
            { key: "place", header: "Place", width: 200 },
          ]}
        >
          {rows.map((row) => (
            <TableRow key={row}>
              <TableCell>
                <ResourceLink href={`#${row}`}>Laptop {row}</ResourceLink>
              </TableCell>
              <TableCell>
                <Badge tone="success">In use</Badge>
              </TableCell>
              <TableCell>Third floor</TableCell>
            </TableRow>
          ))}
        </ResourceTable>
      </div>
    </Shown>
  ),
};
