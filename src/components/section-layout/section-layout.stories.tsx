import { useId, useRef, useState, type CSSProperties } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  ActionMenu,
  Button,
  DescriptionList,
  Section,
  SectionColumn,
  SectionGroup,
  SectionHeading,
  SectionLayout,
  SectionScrollArea,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScrollArea,
  TableSection,
} from "@lesomnus/nox";
import docs from "../../../docs/section-layout.md?raw";

function RecordSections({ name }: { name: string }) {
  return (
    <SectionGroup>
      <Section aria-label={`${name} information`}>
        <DescriptionList
          columns={1}
          rows={[
            { label: "Name", value: name },
            { label: "Alias", value: <code>{name.toLowerCase()}</code> },
          ]}
        />
      </Section>
      <Section aria-label={`${name} connection`}>
        <strong>Connection</strong>
        <span>Ready</span>
        <Button>Refresh status</Button>
      </Section>
      <Section aria-label={`${name} activity`}>
        <strong>Activity</strong>
        <span>Recent activity appears here.</span>
      </Section>
    </SectionGroup>
  );
}
const meta = {
  title: "Layout/SectionLayout",
  component: SectionLayout,
  tags: ["autodocs"],
  parameters: {
    layout: "fullscreen",
    docs: { description: { component: docs } },
  },
  decorators: [
    (Story) => (
      <div
        style={{
          width: "100vw",
          boxSizing: "border-box",
          padding: "calc(3 * var(--ui-space))",
        }}
      >
        <Story />
      </div>
    ),
  ],
  args: {
    align: "center",
    children: (
      <>
        <header style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button>Add entry</Button>
        </header>
        <article aria-label="Workspace">
          <RecordSections name="Workspace" />
        </article>
        <article aria-label="Personal">
          <RecordSections name="Personal" />
        </article>
      </>
    ),
  },
} satisfies Meta<typeof SectionLayout>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const StartAligned: Story = { args: { align: "start", maxWidth: 420 } };
export const FullWidth: Story = { args: { maxWidth: "none" } };
export const Standalone: Story = {
  args: {
    children: (
      <>
        <Section aria-label="Independent information">
          <strong>Information</strong>
          <span>A complete rounded surface.</span>
        </Section>
        <Section aria-label="Independent activity">
          <strong>Activity</strong>
          <span>Independent sections keep their full corner radii.</span>
        </Section>
      </>
    ),
  },
};
export const Headings: Story = {
  render: function Headings(args) {
    const id = useId();
    const headingActions = (name: string) => (
      <>
        <Button variant="toolbar" aria-label={`Add ${name}`}>
          +
        </Button>
        <ActionMenu
          label={`${name} actions`}
          items={[{ label: "Details", run() {} }]}
        />
      </>
    );
    return (
      <SectionLayout {...args}>
        <SectionGroup>
          <Section aria-labelledby={`${id}-sharing`}>
            <SectionHeading
              title="Sharing"
              titleId={`${id}-sharing`}
              actions={headingActions("sharing")}
            />
            <span>Manage workspace access.</span>
          </Section>
          <TableSection aria-labelledby={`${id}-revisions`}>
            <SectionHeading
              title="Revisions"
              titleId={`${id}-revisions`}
              actions={headingActions("revision")}
            />
            <TableScrollArea>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Revision</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell>001</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </TableScrollArea>
          </TableSection>
          <Section aria-labelledby={`${id}-usage`}>
            <SectionHeading title="Usage" titleId={`${id}-usage`} />
            <span>Storage usage for this workspace.</span>
          </Section>
        </SectionGroup>
      </SectionLayout>
    );
  },
};
export const DynamicSections: Story = {
  render: function DynamicSections(args) {
    const [extra, setExtra] = useState(true);
    return (
      <SectionLayout {...args}>
        <Button onClick={() => setExtra((value) => !value)}>
          {extra ? "Remove last section" : "Add last section"}
        </Button>
        <SectionGroup>
          <Section aria-label="Information">
            <strong>Information</strong>
            <span>Related content stays together.</span>
          </Section>
          {extra && (
            <Section aria-label="Optional activity">
              <strong>Activity</strong>
              <span>
                Removing this section restores the preceding surface's lower
                corners.
              </span>
            </Section>
          )}
        </SectionGroup>
      </SectionLayout>
    );
  },
};

export const BoundedSections: Story = {
  render: function BoundedSections(args) {
    const id = useId();
    const states = ["Loading", "Loaded", "Empty", "Error"] as const;
    const [state, setState] = useState<(typeof states)[number]>("Loading");
    return (
      <SectionLayout {...args}>
        <div
          style={{ display: "flex", flexWrap: "wrap", gap: "var(--ui-space)" }}
        >
          {states.map((value) => (
            <Button key={value} onClick={() => setState(value)}>
              {value}
            </Button>
          ))}
        </div>
        <SectionGroup
          style={
            {
              "--ui-section-group-row-size": "clamp(12rem, 30svh, 18rem)",
            } as CSSProperties
          }
        >
          <Section
            aria-labelledby={id + "-activity"}
            aria-busy={state === "Loading"}
          >
            <SectionHeading title="Activity" titleId={id + "-activity"} />
            <SectionScrollArea scrollbarLabel="Scroll activity">
              {state === "Loading" && <p role="status">Loading activity…</p>}
              {state === "Empty" && <p>No activity.</p>}
              {state === "Error" && (
                <p role="alert">Activity could not load.</p>
              )}
              {state === "Loaded" &&
                Array.from({ length: 30 }, (_, index) => (
                  <p key={index}>Event {index + 1}</p>
                ))}
            </SectionScrollArea>
            <footer>Activity retention is 30 days.</footer>
          </Section>
          <TableSection fillHeight aria-labelledby={id + "-usage"}>
            <SectionHeading title="Usage" titleId={id + "-usage"} />
            <TableScrollArea scrollbarLabel="Scroll usage">
              <Table aria-label="Storage" aria-busy={state === "Loading"}>
                <TableHeader>
                  <TableRow>
                    <TableHead>Project</TableHead>
                    <TableHead>Records</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {state === "Loaded" ? (
                    Array.from({ length: 30 }, (_, index) => (
                      <TableRow key={index}>
                        <TableHead scope="row">Project {index + 1}</TableHead>
                        <TableCell>{index * 100}</TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={2}>
                        {state === "Loading" && "Loading usage…"}
                        {state === "Empty" && "No usage."}
                        {state === "Error" && "Usage could not load."}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableScrollArea>
          </TableSection>
        </SectionGroup>
      </SectionLayout>
    );
  },
};

export const Actions: Story = {
  render: function Actions(args) {
    const [count, setCount] = useState(0);
    const ref = useRef<HTMLButtonElement>(null);
    const description = useId();
    return (
      <SectionLayout {...args}>
        <SectionGroup>
          <Section
            as="button"
            ref={ref}
            aria-label="Run validation"
            aria-describedby={description}
            onClick={() => setCount((value) => value + 1)}
          >
            <span
              style={{
                display: "grid",
                gap: "var(--ui-space)",
                textAlign: "start",
              }}
            >
              <strong>Run validation</strong>
              <span id={description}>
                The whole section is an action with shared button feedback.
              </span>
            </span>
          </Section>
          <Section as="button" aria-label="Unavailable action" disabled>
            <span>This action is not available.</span>
          </Section>
        </SectionGroup>
        <output>Actions: {count}</output>
        <Button effect="none" onClick={() => ref.current?.focus()}>
          Focus action
        </Button>
      </SectionLayout>
    );
  },
};

export const ResponsiveColumns: Story = {
  args: {
    maxWidth: "none",
    children: (
      <>
        <SectionGroup aria-label="Directory" columns="2fr 3fr" collapseAt={640}>
          <SectionColumn>
            <Section>Profile</Section>
            <Section>Directory</Section>
            <SectionGroup columns={2}>
              <Section>Password</Section>
              <Section>Account</Section>
            </SectionGroup>
          </SectionColumn>
          <SectionColumn>
            <Section>Hosts</Section>
            <Section>Connections</Section>
          </SectionColumn>
        </SectionGroup>
        <SectionGroup
          aria-label="Permissions"
          columns={2}
          collapseAt={640}
          reverseOnCollapse
        >
          <Section>Bindings</Section>
          <Section>Methods</Section>
        </SectionGroup>
      </>
    ),
  },
};
