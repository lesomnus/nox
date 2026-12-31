import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Avatar,
  Badge,
  Button,
  Icon,
  LinkButton,
  List,
  ListItem,
  RelativeTime,
  Section,
  SectionHeading,
  Stack,
  Text,
} from "@lesomnus/nox";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/List",
  args: { width: 520 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

const people = [
  {
    name: "Lin Wu",
    email: "lin@example.com",
    tone: "success",
    state: "Active",
  },
  {
    name: "Maximiliana Alexandrovna Konstantinopolskaya-Fernandez",
    email: "maximiliana.konstantinopolskaya-fernandez@accounting.example.com",
    tone: "warning",
    state: "Away",
  },
  { name: "Ana Ruiz", email: "ana@example.com", tone: "neutral", state: "Off" },
] as const;

/** Rows that only show something, in line with the heading above them. */
export const Plain: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Section aria-labelledby="members">
        <SectionHeading title="Members" titleId="members" />
        <List aria-labelledby="members" dividers>
          {people.map((person) => (
            <ListItem
              key={person.email}
              leading={<Avatar name={person.name} size={32} aria-hidden />}
              title={person.name}
              description={person.email}
              metadata={<RelativeTime value="2026-01-01T09:00:00Z" />}
              trailing={
                <Badge tone={person.tone} dot>
                  {person.state}
                </Badge>
              }
            />
          ))}
        </List>
      </Section>
    </Frame>
  ),
};

/** The whole row is a link, and the button in it is still a button. */
export const Links: Story = {
  render: function Links({ width }) {
    const [log, setLog] = useState("");
    return (
      <Frame width={width}>
        <List aria-label="People">
          {people.map((person, index) => (
            <ListItem
              key={person.email}
              href={`#${person.email}`}
              aria-current={index === 2 ? "page" : undefined}
              onClick={() => setLog(`open ${index}`)}
              leading={<Avatar name={person.name} size={32} aria-hidden />}
              title={person.name}
              description={person.email}
              metadata={person.state}
              actions={
                <Button
                  type="button"
                  iconOnly
                  aria-label={`Edit ${person.name}`}
                  onClick={() => setLog(`edit ${index}`)}
                >
                  <Icon name="edit" />
                </Button>
              }
            />
          ))}
        </List>
        <Text role="status">{log}</Text>
      </Frame>
    );
  },
};

/** A link in the second line and a button at the end work on their own. */
export const ControlsInside: Story = {
  render: function ControlsInside({ width }) {
    const [log, setLog] = useState("");
    return (
      <Frame width={width}>
        <List aria-label="Reservations" dividers>
          <ListItem
            title="Meeting room 3"
            onClick={() => setLog("open")}
            description={
              <>
                Reserved by{" "}
                <LinkButton
                  variant="text"
                  href="#lin"
                  onClick={() => setLog("person")}
                >
                  Lin Wu
                </LinkButton>
              </>
            }
            metadata="Tomorrow, 9:00"
            trailing={<Button onClick={() => setLog("cancel")}>Cancel</Button>}
          />
        </List>
        <Text role="status">{log}</Text>
      </Frame>
    );
  },
};

/** Rows that are buttons, lower and with lines between them. */
export const Buttons: Story = {
  render: function Buttons({ width }) {
    const [log, setLog] = useState("");
    return (
      <Frame width={width}>
        <List aria-label="Exports" size="compact" dividers>
          <ListItem
            title="CSV"
            metadata="12 KB"
            onClick={() => setLog("csv")}
          />
          <ListItem
            title="PDF"
            metadata="Not in your plan"
            disabled
            onClick={() => setLog("pdf")}
          />
          <ListItem
            title="JSON"
            metadata="31 KB"
            onClick={() => setLog("json")}
          />
        </List>
        <Text role="status">{log}</Text>
      </Frame>
    );
  },
};

const plans = [
  ["free", "Free", "For one person"],
  ["team", "Team", "Up to twenty people"],
  ["old", "Classic", "No longer sold"],
  ["large", "Large", "With support by phone"],
];

/** A listbox: the arrows, Home, End and letters move, Space and Enter choose. */
export const Single: Story = {
  render: function Single({ width }) {
    const [value, setValue] = useState<string | null>(null);
    return (
      <Frame width={width}>
        <Stack padding="sm" radius="lg" background="surface">
          <List
            aria-label="Plan"
            selection="single"
            value={value}
            onValueChange={setValue}
          >
            {plans.map(([id, title, description]) => (
              <ListItem
                key={id}
                value={id}
                title={title}
                description={description}
                disabled={id === "old"}
              />
            ))}
          </List>
        </Stack>
      </Frame>
    );
  },
};

export const Multiple: Story = {
  render: function Multiple({ width }) {
    const [value, setValue] = useState(["team"]);
    return (
      <Frame width={width}>
        <Stack padding="sm" radius="lg" background="surface">
          <List
            aria-label="Plans"
            size="compact"
            selection="multiple"
            value={value}
            onValueChange={setValue}
          >
            {plans.map(([id, title]) => (
              <ListItem key={id} value={id} title={title} />
            ))}
          </List>
        </Stack>
      </Frame>
    );
  },
};

/** Long text on as many lines as it needs. */
export const Wrapped: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <List aria-label="Activity">
        {people.map((person) => (
          <ListItem
            key={person.email}
            truncate={false}
            leading={<Avatar name={person.name} size={24} aria-hidden />}
            title={person.name}
            description={`Wrote to ${person.email} about the winter storms and the long nights at the coast.`}
          />
        ))}
      </List>
    </Frame>
  ),
};

/** The list says itself that rows are on their way, that there are none, or what went wrong. */
export const States: Story = {
  render: function States({ width }) {
    const [tries, setTries] = useState(0);
    return (
      <Frame width={width}>
        <Stack gap="lg">
          <List aria-label="Waiting" dividers pending />
          <List aria-label="Nothing" empty="No bookings this week" />
          <List
            aria-label="Failed"
            error={`The server does not answer. Tried ${tries + 1} times.`}
            onRetry={() => setTries(tries + 1)}
          />
        </Stack>
      </Frame>
    );
  },
};

/** A tall row with its ends at the middle, and in line with the title. */
export const Aligned: Story = {
  render: () => (
    <div style={{ width: 320 }}>
      <List dividers aria-label="Reports">
        {(["center", "start"] as const).map((align) => (
          <ListItem
            key={align}
            align={align}
            truncate={false}
            data-align-case={align}
            title="A camera with a lens"
            description={
              <Text as="p">
                It was used eight times in this month, by three people of two
                teams, and came back late once.
              </Text>
            }
            actions={<Button>Details</Button>}
          />
        ))}
      </List>
    </div>
  ),
};
