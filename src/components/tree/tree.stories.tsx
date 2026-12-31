import { useState, type ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Badge,
  Button,
  Icon,
  Section,
  SectionHeading,
  Stack,
  Tree,
  TreeItem,
} from "@lesomnus/nox";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/Tree",
  args: { width: 340 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

type Place = { id: string; in?: string; name: string; kind: string };
const places: Place[] = [
  { id: "hq", name: "Headquarters", kind: "Building" },
  { id: "f1", in: "hq", name: "First floor", kind: "Floor" },
  { id: "lobby", in: "f1", name: "Lobby", kind: "Room" },
  { id: "store", in: "f1", name: "Storage", kind: "Room" },
  { id: "rack", in: "store", name: "Rack A", kind: "Rack" },
  { id: "f2", in: "hq", name: "Second floor", kind: "Floor" },
  {
    id: "lab",
    in: "f2",
    name: "Laboratory for electromagnetic compatibility",
    kind: "Room",
  },
  { id: "annex", name: "Annex", kind: "Building" },
];

/** Records that name what they are in become items in items. */
const within = (parent?: string): ReactNode =>
  places
    .filter((place) => place.in === parent)
    .map((place) => (
      <TreeItem
        key={place.id}
        value={place.id}
        title={place.name}
        description={place.kind}
        leading={<Icon name="place" />}
      >
        {within(place.id)}
      </TreeItem>
    ));

/** Everything is open at first, and one item can be chosen. */
export const Default: Story = {
  render: function Default({ width }) {
    const [value, setValue] = useState<string | null>("store");
    return (
      <Frame width={width}>
        <Section>
          <SectionHeading title="Places" />
          <Tree
            aria-label="Places"
            defaultExpanded="all"
            value={value}
            onValueChange={setValue}
          >
            {within()}
          </Tree>
          <output>Chosen: {value}</output>
        </Section>
      </Frame>
    );
  },
};

/** Every row is a link, with something at the end. */
export const Links: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Tree aria-label="Contents" size="compact" defaultExpanded={["a"]}>
        <TreeItem
          value="a"
          title="Meeting room"
          href="#a"
          trailing={<Badge>3</Badge>}
        >
          <TreeItem value="b" title="Projector" href="#b" aria-current="page" />
          <TreeItem value="c" title="Table" href="#c" disabled />
          <TreeItem value="d" title="Cabinet" href="#d" trailing="2 items">
            <TreeItem value="e" title="Cable" href="#e" />
            <TreeItem value="f" title="Adapter" href="#f" />
          </TreeItem>
        </TreeItem>
        <TreeItem value="g" title="Workshop" href="#g" />
      </Tree>
    </Frame>
  ),
};

/** The app keeps what is open. Without a choice a press opens the item. */
export const Controlled: Story = {
  render: function Controlled({ width }) {
    const [open, setOpen] = useState<string[]>(["hq"]);
    return (
      <Frame width={width}>
        <Stack gap="sm" align="stretch">
          <Stack direction="row" gap="sm">
            <Button
              size="compact"
              onClick={() => setOpen(places.map(({ id }) => id))}
            >
              Open all
            </Button>
            <Button size="compact" onClick={() => setOpen([])}>
              Close all
            </Button>
          </Stack>
          <Tree
            aria-label="Places"
            expanded={open}
            onExpandedChange={(value, expanded) =>
              setOpen((all) =>
                expanded
                  ? [...all, value]
                  : all.filter((other) => other !== value),
              )
            }
          >
            {within()}
          </Tree>
        </Stack>
      </Frame>
    );
  },
};
