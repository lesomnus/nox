import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  AppShell,
  Button,
  DetailPage,
  ListPage,
  PageToolbar,
  PageSearch,
  ResourceLink,
  ResourceTable,
  Section,
  SectionGroup,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@lesomnus/nox";

const meta = {
  title: "Layout/Resource pages",
  parameters: { layout: "fullscreen", fullWidth: true },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
const columns = [
  { key: "name", header: "Name", width: 208 },
  { key: "description", header: "Description", width: 280, grow: true },
  { key: "date", header: "Created", width: 184 },
];
function Example({
  state = "ready",
  long = false,
}: {
  long?: boolean;
  state?: "ready" | "loading" | "empty" | "error" | "detail";
}) {
  const [navigation, toggle] = useState(true);
  const [current, set] = useState(state);
  const [search, find] = useState("");
  const [count, show] = useState(40);
  const toolbar = (
    <PageToolbar
      center={
        current === "detail" ? (
          <span>Details</span>
        ) : (
          <PageSearch
            aria-label="Search"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
        )
      }
      actions={<Button onClick={() => set("ready")}>Refresh</Button>}
    >
      {current === "detail" ? (
        <Button onClick={() => set("ready")}>Back</Button>
      ) : (
        <Button aria-expanded={navigation} onClick={() => toggle(!navigation)}>
          Menu
        </Button>
      )}
    </PageToolbar>
  );
  const rows = Array.from({ length: count }, (_, i) => i + 1).filter((n) =>
    ("Project " + n).toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <AppShell
      navigation={
        navigation && (
          <nav
            style={{ width: 57, padding: 4, boxSizing: "border-box" }}
            aria-label="Projects"
          >
            <Button aria-label="Projects" onClick={() => set("ready")}>
              P
            </Button>
          </nav>
        )
      }
    >
      {current === "detail" ? (
        <DetailPage toolbar={toolbar}>
          <SectionGroup>
            <Section>Project</Section>
            <Section>Details</Section>
            {long &&
              Array.from({ length: 40 }, (_, i) => (
                <Section key={i}>Milestone {i + 1}</Section>
              ))}
          </SectionGroup>
        </DetailPage>
      ) : (
        <ListPage toolbar={toolbar}>
          <ResourceTable
            label="Projects"
            columns={columns}
            pending={current === "loading"}
            empty={current === "empty" || !rows.length ? "No projects" : null}
            error={current === "error" ? "Could not load projects" : null}
            onRetry={() => set("ready")}
            onMore={
              current === "ready" && !search && count === 40
                ? () => show(80)
                : undefined
            }
          >
            {current === "ready" &&
              rows.map((n) => (
                <TableRow key={n}>
                  <TableCell>
                    <ResourceLink
                      href={"#project-" + n}
                      detail={"project-" + n}
                      onClick={(e) => {
                        if (
                          !e.metaKey &&
                          !e.ctrlKey &&
                          !e.shiftKey &&
                          !e.altKey
                        ) {
                          e.preventDefault();
                          set("detail");
                        }
                      }}
                    >
                      Project {n}
                    </ResourceLink>
                  </TableCell>
                  <TableCell>Assembly</TableCell>
                  <TableCell>Dec 21</TableCell>
                </TableRow>
              ))}
          </ResourceTable>
        </ListPage>
      )}
    </AppShell>
  );
}
export const List: Story = { render: () => <Example /> };
export const Loading: Story = { render: () => <Example state="loading" /> };
export const Empty: Story = { render: () => <Example state="empty" /> };
export const ErrorState: Story = { render: () => <Example state="error" /> };
export const Detail: Story = { render: () => <Example state="detail" /> };
export const LongDetail: Story = {
  render: () => <Example state="detail" long />,
};
export const Reference: Story = {
  render: () => (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>Project</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  ),
};
