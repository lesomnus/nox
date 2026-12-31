import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import {
  Checkbox,
  LinkButton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@lesomnus/nox";

const meta = {
  title: "Components/LinkButton",
  component: LinkButton,
  tags: ["autodocs"],
  args: { href: "#account", children: "Personal account" },
} satisfies Meta<typeof LinkButton>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const WithoutArrow: Story = { args: { trailing: null } };
export const Truncated: Story = {
  args: {
    children: "A long account name that does not fit inside this link",
    style: { width: 180 },
  },
};
export const NewTab: Story = {
  args: {
    href: "https://github.com/lesomnus/nox",
    target: "_blank",
    rel: "noreferrer",
    children: "Nox repository",
  },
};

/** As part of a sentence, a breadcrumb or a value. */
export const InText: Story = {
  args: { variant: "text", children: "Head office" },
  render: (args) => (
    <p style={{ width: 220, lineHeight: 1.5 }}>
      The laptop is in <LinkButton {...args} /> since May, and its owner is{" "}
      <LinkButton {...args}>a person with a long name</LinkButton>.
    </p>
  ),
};
/** The arrow alone, with a name. */
export const OnlyArrow: Story = {
  args: { children: undefined, "aria-label": "Show the account" },
};

export const TableIcon: Story = {
  args: {
    variant: "table",
    href: "#oak",
    children: "Release notes",
    detail: "oak",
    style: { width: 240 },
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden>
        <path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h8" />
      </svg>
    ),
  },
};

export const TableRows: Story = {
  render: function SessionLinks(args) {
    const [selected, setSelected] = useState<string[]>([]);
    const plain = "plain" in args && args.plain;
    return (
      <Table aria-label="Sessions">
        <TableHeader>
          <TableRow>
            <TableHead aria-label="Select" />
            <TableHead>Name</TableHead>
            <TableHead>State</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {[
            { name: "Release notes", alias: "oak", state: "Working" },
            { name: "Review changes", alias: "seal", state: "Stopped" },
          ].map(({ name, alias, state }) => (
            <TableRow key={alias} selected={selected.includes(alias)}>
              <TableCell>
                <Checkbox
                  aria-label={`Select ${name}`}
                  checked={selected.includes(alias)}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setSelected((current) =>
                      checked
                        ? [...current, alias]
                        : current.filter((value) => value !== alias),
                    );
                  }}
                />
              </TableCell>
              <TableCell>
                <LinkButton
                  variant="table"
                  plain={plain}
                  detail={alias}
                  inactive={state === "Stopped"}
                  href={`#${alias}`}
                >
                  {name}
                </LinkButton>
              </TableCell>
              <TableHead scope="row">{state}</TableHead>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  },
};
/** The surface of a link shows while the pointer is on it. */
export const PlainTableRows: Story = {
  ...TableRows,
  args: { variant: "table", plain: true },
};
