import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  AppShell,
  Badge,
  Button,
  Checkbox,
  DetailPage,
  Dialog,
  Pagination,
  DialogBody,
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
  UIProvider,
  type ResourceSort,
  type UIMessage,
  Stack,
  Text,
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
const people = ["Kim", "Lee", "Park"];
function NarrowExample({ pending = false }: { pending?: boolean }) {
  const [picked, pick] = useState<number[]>([2]);
  return (
    <div data-frame="" style={{ width: 360, maxWidth: "100%", height: 480 }}>
      <ResourceTable
        label="Assets"
        collapseAt={560}
        pending={pending}
        onMore={pending ? undefined : () => {}}
        columns={[
          {
            key: "pick",
            header: <Checkbox aria-label="Select all" />,
            width: 24,
            narrow: "primary",
          },
          { key: "tag", header: "Tag", width: 80 },
          {
            key: "name",
            header: "Name",
            width: 200,
            grow: true,
            narrow: "primary",
          },
          { key: "state", header: "State", width: 72, narrow: "primary" },
          { key: "place", header: "Place", width: 160, grow: true },
          { key: "id", header: "ID", width: 90, narrow: "hidden" },
          { key: "owner", header: "Owner", width: 90 },
        ]}
      >
        {!pending &&
          Array.from({ length: 12 }, (_, i) => (
            <TableRow key={i} selected={picked.includes(i)}>
              <TableCell>
                <Checkbox
                  aria-label={"Select asset " + i}
                  checked={picked.includes(i)}
                  onChange={() =>
                    pick(
                      picked.includes(i)
                        ? picked.filter((n) => n !== i)
                        : [...picked, i],
                    )
                  }
                />
              </TableCell>
              <TableCell>NB-{100 + i}</TableCell>
              <TableCell>
                <ResourceLink href={"#asset-" + i}>
                  {i === 3
                    ? "A laptop with a name that is too long for a phone"
                    : "Laptop " + i}
                </ResourceLink>
              </TableCell>
              <TableCell>
                <Badge tone="success">In use</Badge>
              </TableCell>
              <TableCell>Head office › 3F › Development</TableCell>
              <TableCell>id-{i}</TableCell>
              <TableCell>{people[i % 3]}</TableCell>
            </TableRow>
          ))}
      </ResourceTable>
    </div>
  );
}
/** Rows are list items while the table is 560px wide or narrower. */
export const Narrow: Story = { render: () => <NarrowExample /> };
export const NarrowLoading: Story = {
  render: () => <NarrowExample pending />,
};
const bought = [
  { name: "Projector", tag: "PJ-1", price: 900 },
  { name: "Camera", tag: "CM-4", price: 2400 },
  { name: "Lens", tag: "", price: 700 },
];
/** The header sorts, and in the narrow layout a menu. */
export const Sorting: Story = {
  render: function Sorting() {
    const [sort, setSort] = useState<ResourceSort>({
      key: "name",
      direction: "ascending",
    });
    const rows = [...bought].sort(
      (a, b) =>
        (sort.key === "name"
          ? a.name.localeCompare(b.name)
          : a.price - b.price) * (sort.direction === "ascending" ? 1 : -1),
    );
    return (
      <div data-frame="" style={{ width: 640, maxWidth: "100%" }}>
        <ResourceTable
          label="Assets"
          collapseAt={560}
          fillHeight={false}
          sort={sort}
          onSortChange={setSort}
          columns={[
            {
              key: "name",
              header: "Name",
              width: 180,
              grow: true,
              sortable: true,
            },
            { key: "tag", header: "Tag", width: 100 },
            {
              key: "price",
              header: "Price",
              width: 100,
              align: "end",
              sortable: true,
            },
          ]}
        >
          {rows.map((row) => (
            <TableRow key={row.name}>
              <TableCell>{row.name}</TableCell>
              <TableCell>{row.tag}</TableCell>
              <TableCell>{row.price}</TableCell>
            </TableRow>
          ))}
        </ResourceTable>
      </div>
    );
  },
};
/** The same rows in both layouts. The narrow one names its values and leaves out empty ones. */
export const Named: Story = {
  render: function Named() {
    const [sort, setSort] = useState<ResourceSort>();
    const rows = [
      ["Lin Wu", "Laptop 13", "2", "2026-12-31", "2027-01-05", "Waiting"],
      [
        "Mina Park",
        "A camera with a very long name that needs more than one line on every phone, and even more than two",
        "1",
        "2026-12-30",
        "-",
        "",
      ],
      ["Sam Reed", "Projector", "1", "2026-12-28", "2027-01-14", "Waiting"],
    ].sort(
      (a, b) =>
        (sort ? a[3]!.localeCompare(b[3]!) : 0) *
        (sort?.direction === "descending" ? -1 : 1),
    );
    return (
      <div data-frame="" style={{ width: 360, maxWidth: "100%" }}>
        <ResourceTable
          label="Loans"
          collapseAt={700}
          fillHeight={false}
          sort={sort}
          onSortChange={setSort}
          columns={[
            { key: "what", header: "What", width: 200, grow: true },
            { key: "who", header: "Who", width: 110 },
            {
              key: "count",
              header: "Quantity",
              width: 80,
              align: "end",
              narrowLabel: true,
              narrowEmpty: "1",
            },
            {
              key: "since",
              header: "Given",
              width: 110,
              narrowLabel: true,
              sortable: true,
              sortDescendingFirst: true,
            },
            { key: "due", header: "Due", width: 100, narrowLabel: "due" },
            {
              key: "receipt",
              header: "Receipt",
              width: 90,
              narrowLabel: true,
            },
          ]}
        >
          {rows.map(([who, what, count, since, due, receipt]) => (
            <TableRow key={who}>
              <TableCell>
                <ResourceLink plain href={`#${who}`}>
                  {what}
                </ResourceLink>
              </TableCell>
              <TableCell>
                <ResourceLink plain href="#person">
                  {who}
                </ResourceLink>
              </TableCell>
              <TableCell>{count}</TableCell>
              <TableCell>{since}</TableCell>
              <TableCell>{due}</TableCell>
              <TableCell>
                {receipt && <Badge tone="warning">{receipt}</Badge>}
              </TableCell>
            </TableRow>
          ))}
        </ResourceTable>
      </div>
    );
  },
};
/** A row grows with its content and keeps the text away from the lines between the rows. */
export const TwoLines: Story = {
  render: () => (
    <ResourceTable
      label="Work"
      fillHeight={false}
      columns={[
        { key: "what", header: "What", width: 220, grow: true },
        { key: "state", header: "State", width: 120 },
        { key: "action", header: "Action", width: 100 },
      ]}
    >
      <TableRow>
        <TableCell>One line</TableCell>
        <TableCell>
          <Badge>Open</Badge>
        </TableCell>
        <TableCell />
      </TableRow>
      <TableRow>
        <TableCell>
          <ResourceLink plain href="#one">
            A link alone
          </ResourceLink>
        </TableCell>
        <TableCell />
        <TableCell>
          <Button variant="outline">Done</Button>
        </TableCell>
      </TableRow>
      <TableRow>
        <TableCell>
          <ResourceLink plain href="#two" detail="Every 90 days">
            Its own second line
          </ResourceLink>
        </TableCell>
        <TableCell />
        <TableCell />
      </TableRow>
      <TableRow>
        <TableCell>
          <Stack gap="none">
            <ResourceLink plain href="#three">
              A caption below the link
            </ResourceLink>
            <Text variant="caption" color="muted">
              Every 90 days
            </Text>
          </Stack>
        </TableCell>
        <TableCell />
        <TableCell />
      </TableRow>
      <TableRow>
        <TableCell>Two badges</TableCell>
        <TableCell>
          <Stack gap="xs" align="start">
            <Badge>Open</Badge>
            <Badge tone="warning">Late</Badge>
          </Stack>
        </TableCell>
        <TableCell />
      </TableRow>
    </ResourceTable>
  ),
};
/** On a phone a button in the row shows the figures that have no room. */
export const Details: Story = {
  render: () => (
    <div data-frame="" style={{ width: 360, maxWidth: "100%" }}>
      <ResourceTable
        label="Report"
        collapseAt={560}
        fillHeight={false}
        columns={[
          { key: "type", header: "Type", width: 160, grow: true },
          { key: "total", header: "Total", width: 80, narrow: "primary" },
          { key: "used", header: "In use", width: 80 },
          { key: "repair", header: "In repair", width: 80, narrow: "details" },
          {
            key: "lost",
            header: <em>Lost</em>,
            label: "Lost",
            width: 80,
            narrow: "details",
          },
        ]}
      >
        {[
          ["Laptops", "55", "50", "4", "1"],
          ["Cameras", "10", "8", "2", ""],
          ["Racks", "1", "1", "", ""],
        ].map((cells) => (
          <TableRow key={cells[0]}>
            {cells.map((cell, index) => (
              <TableCell key={index}>
                {index === 2 ? `${cell} in use` : cell}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </ResourceTable>
    </div>
  ),
};
/** Smaller text, for many columns of figures. */
export const Compact: Story = {
  render: () => (
    <div style={{ width: 640, maxWidth: "100%" }}>
      <ResourceTable
        label="Assets"
        density="compact"
        fillHeight={false}
        columns={[
          { key: "name", header: "Name", width: 180, grow: true },
          { key: "price", header: "Price", width: 100 },
        ]}
      >
        {bought.map((row) => (
          <TableRow key={row.name}>
            <TableCell>{row.name}</TableCell>
            <TableCell>{row.price}</TableCell>
          </TableRow>
        ))}
      </ResourceTable>
    </div>
  ),
};
/** What failed is in the table, with a way to try again. */
export const Failed: Story = {
  render: function Failed() {
    const [tries, setTries] = useState(0);
    return (
      <div style={{ width: 640, maxWidth: "100%", height: 360 }}>
        <ResourceTable
          label="Assets"
          columns={columns}
          error="The assets could not be loaded."
          onRetry={() => setTries(tries + 1)}
        />
        <output>Tries: {tries}</output>
      </div>
    );
  },
};
/** As high as its rows, in a page that scrolls itself. A press anywhere on a row opens it, once. */
export const InPage: Story = {
  render: function InPage() {
    const [opened, setOpened] = useState<string[]>([]);
    const [picked, setPicked] = useState(0);
    return (
      <div style={{ width: 480, maxWidth: "100%" }}>
        <ResourceTable
          label="Bookings"
          fillHeight={false}
          collapseAt={400}
          columns={[
            { key: "pick", header: "", width: 32, narrow: "primary" },
            { key: "name", header: "Name", width: 180, narrow: "primary" },
            { key: "state", header: "State", width: 140 },
          ]}
        >
          {["Meeting", "A name that is much too long for its column"].map(
            (name) => (
              <TableRow
                key={name}
                onClick={() => setOpened([...opened, "row " + name])}
              >
                <TableCell>
                  <Checkbox
                    aria-label={"Pick " + name}
                    onChange={() => setPicked(picked + 1)}
                  />
                </TableCell>
                <TableCell>
                  <ResourceLink
                    plain
                    onClick={() => setOpened([...opened, "link " + name])}
                  >
                    {name}
                  </ResourceLink>
                </TableCell>
                <TableCell>Open</TableCell>
              </TableRow>
            ),
          )}
        </ResourceTable>
        <output>
          Opened: {opened.join(", ")}. Picked: {picked}
        </output>
      </div>
    );
  },
};
/** Few rows, and the pages below them. */
export const Paged: Story = {
  render: function Paged() {
    const [page, setPage] = useState(0);
    return (
      <div style={{ height: 480 }}>
        <ListPage toolbar={<PageToolbar>Assets</PageToolbar>}>
          <ResourceTable label="Assets" columns={columns}>
            {[1, 2, 3].map((n) => (
              <TableRow key={n}>
                <TableCell>
                  <ResourceLink href={"#" + n}>
                    Asset {page * 3 + n}
                  </ResourceLink>
                </TableCell>
                <TableCell>Open</TableCell>
                <TableCell>Today</TableCell>
              </TableRow>
            ))}
          </ResourceTable>
          <Pagination zeroBased page={page} pages={4} onPageChange={setPage} />
        </ListPage>
      </div>
    );
  },
};
/** The name of a record that has no page of its own opens a dialog. */
export const DialogRows: Story = {
  render: function DialogRows() {
    const [name, setName] = useState<string>();
    return (
      <div style={{ width: 640, maxWidth: "100%", height: 360 }}>
        <ResourceTable label="Rooms" columns={columns}>
          {["Room 1", "Room 2"].map((room) => (
            <TableRow key={room}>
              <TableCell>
                <ResourceLink plain onClick={() => setName(room)}>
                  {room}
                </ResourceLink>
              </TableCell>
              <TableCell>Third floor</TableCell>
              <TableCell>Today</TableCell>
            </TableRow>
          ))}
        </ResourceTable>
        <Dialog
          open={name !== undefined}
          onClose={() => setName(undefined)}
          aria-label={name}
        >
          <DialogBody>{name}</DialogBody>
        </Dialog>
      </div>
    );
  },
};
const korean: Partial<Record<UIMessage, string>> = {
  Retry: "다시 시도",
  "Load more": "더 보기",
};
/** The texts inside of components come from UIProvider. */
export const Translated: Story = {
  render: () => (
    <UIProvider
      locale="ko"
      translate={(message, values = {}) =>
        (korean[message] ?? message).replace(/\{(\w+)\}/g, (match, key) =>
          String(values[key] ?? match),
        )
      }
    >
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <ResourceTable
          label="자산"
          columns={[{ key: "name", header: "이름", width: 160 }]}
          error="불러오지 못했습니다."
          onRetry={() => {}}
        />
        <ResourceTable
          label="공간"
          columns={[{ key: "name", header: "이름", width: 160 }]}
          onMore={() => {}}
        />
      </div>
    </UIProvider>
  ),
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
