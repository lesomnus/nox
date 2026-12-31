import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Card,
  CompactNumber,
  Grid,
  Icon,
  Progress,
  Stack,
  Stat,
  StatGroup,
  Text,
  type StatProps,
} from "@lesomnus/nox";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/Stat",
  args: { width: 720 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

const figures: StatProps[] = [
  {
    label: "Active members",
    value: "1,284",
    delta: "4%",
    direction: "up",
    tone: "success",
    description: "since last week",
  },
  {
    label: "Median response",
    value: "128",
    unit: "min",
    delta: "8%",
    direction: "up",
    tone: "danger",
    description: "since last week",
  },
  {
    label: "Open tickets",
    value: "9",
    delta: "3",
    direction: "down",
    tone: "success",
    description: "since last week",
  },
  { label: "Reviews", value: "0", description: "No change since last week" },
];

const cards = (width: number, more?: Partial<StatProps>) => (
  <Frame width={width}>
    <Grid
      role="list"
      aria-label="Figures"
      columns={4}
      below={[
        { width: 640, columns: 2 },
        { width: 280, columns: 1 },
      ]}
      gap="sm"
    >
      {figures.map((figure) => (
        <Stack
          key={String(figure.label)}
          role="listitem"
          padding="lg"
          radius="lg"
          background="surface"
        >
          <Stat {...figure} {...more} />
        </Stack>
      ))}
    </Grid>
  </Frame>
);

/** The direction and the meaning of a change are separate: slower answers are bad news. */
export const Cards: Story = { render: ({ width }) => cards(width) };

/** The label stays, and the placeholders are as high as what comes. */
export const Pending: Story = {
  render: ({ width }) => cards(width, { pending: true }),
};

/** The whole tile is a link with the name of the label. `trailing` can still have a button. */
export const Links: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Grid
        role="list"
        aria-label="Figures"
        columns={4}
        below={[
          { width: 640, columns: 2 },
          { width: 280, columns: 1 },
        ]}
        gap="sm"
      >
        <Stat
          role="listitem"
          variant="tile"
          href="#assets"
          label="Assets"
          value="1,284"
        />
        <Stat
          role="listitem"
          variant="tile"
          href="#overdue"
          label="Overdue"
          value={<Text color="danger">3</Text>}
        />
        <Stat
          role="listitem"
          variant="tile"
          onClick={() => {}}
          label="Open requests"
          value="12"
          description="2 since yesterday"
        />
        <Stat
          role="listitem"
          variant="tile"
          href="#stock"
          label="Low stock"
          pending
        />
      </Grid>
    </Frame>
  ),
};

/** Tiles that filter the list below them. */
export const Pressed: Story = {
  render: function Pressed({ width }) {
    const [filter, setFilter] = useState("missing");
    return (
      <Frame width={width}>
        <Grid role="group" aria-label="Filter" columns={3} gap="sm">
          {["found", "moved", "missing"].map((name, index) => (
            <Stat
              key={name}
              variant="tile"
              label={name}
              value={[12, 3, 5][index]}
              pressed={filter === name}
              onClick={() => setFilter(filter === name ? "" : name)}
            />
          ))}
        </Grid>
      </Frame>
    );
  },
};

/** On its own, in a Card, with a formatted number and something at the end. */
export const Parts: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="lg">
        <Stat label="Projects" value="48" />
        <Stat label="Not measured yet" />
        <Card title="Storage">
          <Stat
            label="Used"
            value="82.4"
            unit="GB"
            description="of 100 GB"
            trailing={<Icon name="more" size="lg" />}
          />
        </Card>
        <Stat
          label="Requests of the last thirty days in all regions"
          value={<CompactNumber value={6547000} />}
          delta="1,204,332,118"
          direction="up"
          description="compared with the thirty days before that"
          trailing={
            <Progress
              aria-label="Share of the limit"
              value={65}
              style={{ inlineSize: 96 }}
            />
          }
        />
      </Stack>
    </Frame>
  ),
};

/** Lines of the same number, or a last one that shares its width. */
export const Group: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="xl">
        {[8, 5].map((count) => (
          <StatGroup key={count} role="list" aria-label={`${count} figures`}>
            {[
              "Items",
              "Rooms",
              "In repair",
              "Missing",
              "Lent",
              "Overdue",
              "Tasks",
              "Low stock",
            ]
              .slice(0, count)
              .map((label, index) => (
                <Stat
                  key={label}
                  role="listitem"
                  variant="tile"
                  label={label}
                  value={String((index * 37) % 140)}
                />
              ))}
          </StatGroup>
        ))}
      </Stack>
    </Frame>
  ),
};
