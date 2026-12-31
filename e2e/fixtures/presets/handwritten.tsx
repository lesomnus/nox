import type { CSSProperties, ReactNode } from "react";
import {
  Alert,
  AppShell,
  Badge,
  BarList,
  Breadcrumb,
  Breadcrumbs,
  DateField,
  DateTimeField,
  FileField,
  Actions as ButtonActions,
  Disclosure,
  FilterBar,
  StatGroup,
  Meter,
  NumberField,
  Pagination,
  Spinner,
  TimeField,
  Tree,
  TreeItem,
  CheckboxField,
  DangerZone,
  DangerZoneRow,
  EmptyState,
  List,
  ListItem,
  MediaCard,
  PageHeader,
  Stat,
  SwitchField,
  Button,
  Checkbox,
  Comment,
  CommentActions,
  CommentComposer,
  CommentDateDivider,
  CommentFormatToolbar,
  CommentReactions,
  CommentThread,
  DatePicker,
  DetailPage,
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Drawer,
  Form,
  FormField,
  LinkButton,
  ListPage,
  Mention,
  PageSearch,
  PageToolbar,
  Progress,
  Radio,
  ReactionPicker,
  ResourceLink,
  ResourceTable,
  ScrollArea,
  Section,
  Avatar as NoxAvatar,
  PageTransition,
  SectionColumn,
  SectionGroup,
  SectionHeading,
  SectionLayout,
  SectionScrollArea,
  SegmentedControl,
  SettingSection,
  Skeleton,
  SplitLayout,
  Switch,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  TableScrollArea,
  TableSection,
  Tabs,
  ValueMenu,
} from "@lesomnus/nox";
import { PlusIcon } from "@lesomnus/nox/icons";

/*
 * What somebody would write who does not know the palette. Where a primitive only arranges, this
 * is plain HTML and CSS without Nox, so a wrong primitive cannot be wrong in the same way here.
 */
const row: CSSProperties = { display: "flex", alignItems: "center", gap: 8 };
const column: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 8,
};
const tags: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  rowGap: 8,
  columnGap: 4,
};
const card: CSSProperties = {
  padding: 16,
  border: "1px solid",
  borderRadius: 10,
};
const badge: CSSProperties = {
  width: "fit-content",
  paddingInline: 8,
  border: "1px solid",
  borderRadius: 999,
};
const setting: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  flexWrap: "wrap",
  gap: 12,
};
const settingName: CSSProperties = { flex: "1 1 0", minWidth: 80 };
const atTop: CSSProperties = { alignContent: "start" };
const Block = ({ w, h = 20 }: { w: number; h?: number }) => (
  <div style={{ width: w, height: h }} />
);
const long =
  "Quarterly accessibility review for the shared component library and its documentation";
const photo =
  "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22320%22 height=%22180%22/%3E";
const views = [
  { id: "one", label: "One" },
  { id: "two", label: "Two" },
];
const options = [
  { value: "one", label: "One" },
  { value: "two", label: "Two" },
];
const nothing = () => {};
const emojis = ["👍", "🎉", "❤️"];
const Avatar = ({ children }: { children?: ReactNode }) => (
  <div
    style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      height: "100%",
      borderRadius: 999,
    }}
  >
    {children && <span style={{ fontSize: "0.75rem" }}>{children}</span>}
  </div>
);
const StarterSection = () => (
  <Section aria-label="Section">
    <SectionHeading title="Section" />
    <div style={{ ...column, gap: 8 }}>
      <span>Say what this section is about.</span>
    </div>
  </Section>
);
const Actions = () => (
  <CommentActions>
    <ReactionPicker choices={emojis} onToggle={nothing} />
  </CommentActions>
);
const Reactions = () => (
  <CommentReactions
    reactions={{ "👍": 2, "🎉": 1 }}
    myReactions={["👍"]}
    onToggle={nothing}
  />
);
const composer = {
  label: "Write a comment",
  submitLabel: "Send",
  value: "",
  onChange: nothing,
  onSubmit: nothing,
};

/** One column to two columns with 1:2, by the width of what is around it. */
const Split = ({ children }: { children: ReactNode }) => (
  <>
    <style>{`
      [data-frame] { container-type: inline-size }
      .split { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) }
      @container (width < 480px) { .split { grid-template-columns: minmax(0, 1fr) } }
    `}</style>
    <div className="split">{children}</div>
  </>
);

const Figures = ({ children }: { children: ReactNode[] }) => (
  <>
    <style>{`
      [data-frame] { container-type: inline-size }
      .figures { display: grid; gap: 12px; grid-template-columns: repeat(3, minmax(0, 1fr)) }
      .figures > div { box-sizing: border-box; padding: 16px }
      @container (width < 560px) { .figures { grid-template-columns: repeat(2, minmax(0, 1fr)) } }
      @container (width < 320px) { .figures { grid-template-columns: minmax(0, 1fr) } }
    `}</style>
    <div className="figures">
      {children.map((figure, index) => (
        <div key={index}>{figure}</div>
      ))}
    </div>
  </>
);

export const handwritten: Record<string, () => ReactNode> = {
  row: () => (
    <div style={row}>
      <Block w={40} />
      <Block w={60} h={32} />
      <Block w={20} />
    </div>
  ),
  column: () => (
    <div style={column}>
      <Block w={40} />
      <div>{long}</div>
      <Block w={20} />
    </div>
  ),
  wrap: () => (
    <div style={tags}>
      {Array.from({ length: 9 }, (_, i) => (
        <Block key={i} w={90} />
      ))}
    </div>
  ),
  center: () => (
    <div style={{ display: "grid", placeItems: "center", height: 160 }}>
      <Block w={120} />
    </div>
  ),
  align: () => (
    <div style={{ height: 80 }}>
      <div style={{ width: 120, height: 20, marginLeft: "auto" }} />
    </div>
  ),
  padding: () => (
    <div style={{ padding: 12 }}>
      <div>{long}</div>
    </div>
  ),
  "sized box": () => (
    <div style={row}>
      <div style={{ width: 96, height: 96 }}>
        <Block w={20} />
      </div>
      <Block w={30} />
    </div>
  ),
  "expanded, short": () => (
    <div style={row}>
      <div style={{ flex: 1, minWidth: 0 }}>Lin</div>
      <Block w={96} />
    </div>
  ),
  "expanded, long": () => (
    <div style={row}>
      <div style={{ flex: 1, minWidth: 0 }}>{long}</div>
      <div style={{ flex: "0 1 96px", height: 20 }} />
    </div>
  ),
  "expanded twice, 1:2": () => (
    <div style={row}>
      <div style={{ flex: 1 }} />
      <div style={{ flex: 2 }} />
    </div>
  ),
  "flexible, short": () => (
    <div style={row}>
      <div>Lin</div>
      <Block w={96} />
    </div>
  ),
  "flexible, long": () => (
    <div style={row}>
      <div style={{ flex: "0 1 auto", minWidth: 0 }}>{long}</div>
      <div style={{ flex: "none", width: 96, height: 96 }}>
        <Block w={20} />
      </div>
    </div>
  ),
  split: () => (
    <Split>
      <div>{long}</div>
      <Block w={30} h={40} />
    </Split>
  ),

  "title and action": () => (
    <div style={row}>
      <h2
        style={{
          flex: 1,
          margin: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          font: "600 1.2em/1.25 var(--ui-font-sans)",
          letterSpacing: "-0.025em",
        }}
      >
        {long}
      </h2>
      <div style={{ width: 96, flex: "none" }}>
        <Button type="button">Save</Button>
      </div>
    </div>
  ),
  "title, spacer and actions": () => (
    <div style={row}>
      <span>Profile</span>
      <div style={{ flexGrow: 1 }} />
      <Button type="button">Button</Button>
      <Block w={24} />
    </div>
  ),
  "wrapping tags": () => (
    <div style={tags}>
      {[
        "Design",
        "Engineering",
        "Documentation",
        "Research",
        "Accessibility",
        "Release management",
      ].map((tag) => (
        <div key={tag} style={{ padding: 12 }}>
          <span>{tag}</span>
        </div>
      ))}
    </div>
  ),
  "badge over photo": () => (
    <div style={{ position: "relative" }}>
      <div style={{ aspectRatio: "16 / 9" }}>
        <img
          src={photo}
          alt=""
          style={{ display: "block", width: 96, height: 96 }}
        />
      </div>
      <div style={{ position: "absolute", top: 0, right: 0, padding: 8 }}>
        <span>In review</span>
      </div>
    </div>
  ),
  "split of a photo and its text": () => (
    <Split>
      <div style={{ aspectRatio: "16 / 9" }} />
      <div style={column}>
        <span>{long}</span>
        <div style={{ height: 1 }} />
      </div>
    </Split>
  ),

  headings: () => (
    <div style={column}>
      <h1
        style={{
          margin: 0,
          font: "600 1.5em/1.2 var(--ui-font-sans)",
          letterSpacing: "-0.03em",
        }}
      >
        Title
      </h1>
      <h2
        style={{
          margin: 0,
          font: "600 1.2em/1.25 var(--ui-font-sans)",
          letterSpacing: "-0.025em",
        }}
      >
        Heading
      </h2>
      <span>{long}</span>
    </div>
  ),
  "fields in a row": () => (
    <div style={row}>
      <FormField label="Label" htmlFor="row" style={{ flex: 1, minWidth: 0 }}>
        <input id="row" />
      </FormField>
      <Button type="button">Button</Button>
    </div>
  ),

  card: () => (
    <div style={card}>
      <div style={{ ...column, gap: 4 }}>
        <span style={{ fontWeight: 600, lineHeight: 1.4 }}>Card title</span>
        <span>Say what this card is about.</span>
      </div>
    </div>
  ),
  "card with other content": () => (
    <div style={card}>
      <span>{long}</span>
    </div>
  ),
  badge: () => (
    <div style={row}>
      <div style={badge}>
        <span style={{ fontSize: "0.85em" }}>New</span>
      </div>
      <span>Inbox</span>
    </div>
  ),
  "badge, long": () => (
    <div style={badge}>
      <span style={{ fontSize: "0.85em" }}>{long}</span>
    </div>
  ),
  price: () => (
    <div style={row}>
      <span style={{ fontSize: "1.5rem", fontWeight: 600 }}>$29</span>
      <span>a month</span>
    </div>
  ),
  avatar: () => (
    <div style={row}>
      <img src={photo} alt="" style={{ width: 40, height: 40 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <span>{long}</span>
      </div>
    </div>
  ),
  "setting row": () => (
    <div style={setting}>
      <span style={settingName}>Setting</span>
      <Switch label="Setting" checked={false} onChange={nothing} />
    </div>
  ),
  "setting row, long": () => (
    <div style={setting}>
      <span style={settingName}>{long}</span>
      <Switch label="Setting" checked={false} onChange={nothing} />
    </div>
  ),

  stack: () => (
    <div style={column}>
      <Block w={40} />
      <Block w={60} />
    </div>
  ),
  box: () => (
    <div style={{ padding: 12 }}>
      <Block w={40} />
    </div>
  ),
  grid: () => (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        gap: 8,
      }}
    >
      <Block w={40} />
      <div>
        <Block w={20} h={40} />
      </div>
      <div style={{ gridColumn: "1 / -1" }}>
        <div>{long}</div>
      </div>
    </div>
  ),
  layer: () => (
    <div style={{ position: "relative", height: 120 }}>
      <div style={{ position: "absolute", top: 0, right: 0, padding: 8 }}>
        <Block w={30} />
      </div>
      <div style={{ position: "absolute", bottom: 0, left: 0, padding: 8 }}>
        <Block w={30} />
      </div>
    </div>
  ),
  divider: () => (
    <div style={column}>
      <Block w={40} />
      <div style={{ height: 1 }} />
      <Block w={40} />
    </div>
  ),
  image: () => (
    <img
      src={photo}
      alt=""
      style={{ display: "block", width: 96, height: 96 }}
    />
  ),
  icon: () => (
    <div style={row}>
      <PlusIcon />
      <span>Text</span>
    </div>
  ),
  container: () => (
    // The gutters are 4% of what is around it, from 12 to 36 pixels.
    <div
      style={{
        boxSizing: "content-box",
        maxWidth: 720,
        marginInline: "auto",
        paddingInline: "clamp(12px, 4%, 36px)",
      }}
    >
      <div>{long}</div>
    </div>
  ),

  buttons: () => (
    <div style={row}>
      <Button type="button">Button</Button>
      <LinkButton href="#">Link</LinkButton>
      <Checkbox aria-label="Option" />
      <Radio aria-label="Option" />
      <Switch label="Setting" checked={false} onChange={nothing} />
    </div>
  ),
  choices: () => (
    <div style={column}>
      <SegmentedControl
        label="View"
        value="one"
        options={options}
        onChange={nothing}
      />
      <ValueMenu
        label="Option"
        value="one"
        options={options}
        choose={nothing}
      />
      <DatePicker label="Date" placeholder="Choose a date" />
      <Tabs
        aria-label="Views"
        value="one"
        items={views}
        onValueChange={nothing}
      />
      <PageSearch aria-label="Search" />
    </div>
  ),
  form: () => (
    <Form>
      <FormField label="Label" htmlFor="one">
        <input id="one" />
      </FormField>
      <FormField label="Label" htmlFor="two">
        <input id="two" />
      </FormField>
      <FormField label="Label" htmlFor="three">
        <textarea id="three" rows={3} />
      </FormField>
      <FormField label="Option">
        <Checkbox aria-label="Option" />
      </FormField>
      <FormField label="Option">
        <ValueMenu
          label="Option"
          value="one"
          options={options}
          choose={nothing}
        />
      </FormField>
    </Form>
  ),
  status: () => (
    <div style={column}>
      <Skeleton width="60%" />
      <Progress aria-label="Progress" value={40} />
    </div>
  ),
  dialog: () => (
    <Dialog open onClose={nothing}>
      <DialogHeader>
        <DialogTitle>Dialog title</DialogTitle>
      </DialogHeader>
      <DialogBody>
        <span>Say what this dialog is about.</span>
      </DialogBody>
      <DialogFooter>
        <Button type="button">Close</Button>
      </DialogFooter>
    </Dialog>
  ),
  "dialog with a description": () => (
    <Dialog open onClose={nothing}>
      <DialogHeader>
        <DialogTitle>Title</DialogTitle>
        <DialogDescription>Description</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <span>{long}</span>
      </DialogBody>
      <DialogFooter>
        <Button type="button">Button</Button>
      </DialogFooter>
    </Dialog>
  ),
  drawer: () => (
    <Drawer open onClose={nothing}>
      <div style={{ ...column, gap: 12, padding: 16 }}>
        <span style={{ fontWeight: 600 }}>Drawer title</span>
        <span>Say what this drawer is about.</span>
      </div>
    </Drawer>
  ),

  comments: () => (
    <div style={column}>
      <CommentDateDivider value="2026-06-04T09:00:00" />
      <Comment author="Mina" metadata="09:00">
        Can you review the chart?
      </Comment>
      <Comment
        author="Mina"
        metadata="09:00"
        avatar={<Avatar />}
        actions={<Actions />}
        reactions={<Reactions />}
      >
        <Mention>@Alex</Mention> {long}
      </Comment>
      <CommentThread count={1} expanded onExpandedChange={nothing}>
        <Comment author="Alex" metadata="09:12">
          It has the numbers of today now.
        </Comment>
      </CommentThread>
      <CommentThread count={1} expanded={false} onExpandedChange={nothing} />
      <CommentComposer
        {...composer}
        toolbar={
          <CommentFormatToolbar
            items={[
              { value: "**", label: "Bold", icon: "B" },
              { value: "_", label: "Italic", icon: "I" },
            ]}
            onSelect={nothing}
          />
        }
      />
    </div>
  ),
  discussion: () => (
    <div>
      <Comment
        author="Mina"
        avatar={<Avatar>M</Avatar>}
        metadata="09:00"
        actions={<Actions />}
        reactions={<Reactions />}
      >
        Can you review the chart?
      </Comment>
      <CommentThread count={1} expanded onExpandedChange={nothing}>
        <Comment
          author="Alex"
          avatar={<Avatar>A</Avatar>}
          metadata="09:12"
          replyTo={<Mention>@Mina</Mention>}
        >
          It has the numbers of today now.
        </Comment>
      </CommentThread>
      <Comment author="Noor" avatar={<Avatar>N</Avatar>} metadata="09:30">
        Thanks, I will share it with the team.
      </Comment>
      <CommentComposer {...composer} />
    </div>
  ),

  sections: () => (
    <SectionLayout>
      <SectionGroup>
        <Section aria-label="Section">
          <SectionHeading title="Section" />
          <span>{long}</span>
        </Section>
        <Section aria-label="Section">
          <SectionScrollArea scrollbarLabel="Scroll section">
            Content
          </SectionScrollArea>
        </Section>
      </SectionGroup>
    </SectionLayout>
  ),
  "section columns": () => (
    <SectionGroup columns="2fr 3fr" collapseAt={400}>
      <SectionColumn>
        <Section aria-label="Profile" style={atTop}>
          <SectionHeading title="Profile" />
          <span>Say who this is about.</span>
        </Section>
        <Section aria-label="Contact" style={atTop}>
          <SectionHeading title="Contact" />
          <span>Say where they are.</span>
        </Section>
      </SectionColumn>
      <SectionColumn>
        <Section aria-label="Activity" style={atTop}>
          <SectionHeading title="Activity" />
          <span>Say what happened last.</span>
        </Section>
        <Section aria-label="Notes" style={atTop}>
          <SectionHeading title="Notes" />
          <span>Say what else to know.</span>
        </Section>
      </SectionColumn>
    </SectionGroup>
  ),
  "section columns, nested": () => (
    <SectionGroup columns="2fr 3fr" collapseAt={400}>
      <SectionColumn>
        <StarterSection />
        <SectionGroup>
          <StarterSection />
          <StarterSection />
        </SectionGroup>
      </SectionColumn>
      <Section aria-label="Section">{long}</Section>
    </SectionGroup>
  ),
  avatars: () => (
    <div style={row}>
      <NoxAvatar name="Mina" />
      <NoxAvatar name="Mina" size={64} />
    </div>
  ),
  "avatar and name": () => (
    <div style={row}>
      <NoxAvatar name="Mina" />
      <span>Mina</span>
    </div>
  ),
  "page transition": () => (
    <PageTransition>
      <span>{long}</span>
    </PageTransition>
  ),
  table: () => (
    <TableSection aria-label="Records">
      <TableScrollArea scrollbarLabel="Scroll records">
        <Table aria-label="Records">
          <TableCaption>Records</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>Value</TableCell>
            </TableRow>
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell>Total</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </TableScrollArea>
    </TableSection>
  ),
  "resource table": () => (
    <ResourceTable
      label="Records"
      columns={[{ key: "name", header: "Name", width: 200, grow: true }]}
    >
      <TableRow>
        <TableCell>
          <ResourceLink href="#">Record</ResourceLink>
        </TableCell>
      </TableRow>
    </ResourceTable>
  ),
  "list page": () => (
    <AppShell>
      <ListPage>
        <PageToolbar>
          <span>Projects</span>
        </PageToolbar>
        <span>{long}</span>
      </ListPage>
    </AppShell>
  ),
  "detail page": () => (
    <AppShell>
      <DetailPage>
        <PageToolbar>Title</PageToolbar>
        <SectionLayout>
          <Section aria-label="Section">Body</Section>
        </SectionLayout>
      </DetailPage>
    </AppShell>
  ),
  "scroll area": () => (
    <div style={{ height: 80 }}>
      <ScrollArea scrollbarLabel="Scroll content">
        <div style={{ height: 200 }}>{long}</div>
      </ScrollArea>
    </div>
  ),
  badges: () => (
    <div style={row}>
      <Badge>Active</Badge>
      <Badge tone="success" dot>
        Active
      </Badge>
      <span>Text</span>
    </div>
  ),
  figures: () => (
    <Figures>
      <Stat
        label="Active members"
        value="1,284"
        delta="4%"
        direction="up"
        description="since last week"
      />
      <Stat
        label="Median response"
        value="128"
        unit="min"
        delta="8%"
        direction="up"
        description="since last week"
      />
      <Stat
        label="Open tickets"
        value="9"
        delta="3"
        direction="down"
        description="since last week"
      />
    </Figures>
  ),
  stat: () => (
    <Stat
      label="Active members"
      value="1,284"
      delta="4%"
      direction="up"
      description="since last week"
    />
  ),
  "empty state": () => (
    <EmptyState
      title="Nothing here yet"
      description="Say what appears here, and how."
    />
  ),
  pagination: () => <Pagination page={1} pages={3} onPageChange={() => {}} />,
  breadcrumbs: () => (
    <>
      <Breadcrumbs>
        <Breadcrumb href="#">Projects</Breadcrumb>
        <Breadcrumb href="#">Website</Breadcrumb>
      </Breadcrumbs>
      <Breadcrumbs>
        <Breadcrumb href="#">Page</Breadcrumb>
        <Breadcrumb href="#">Page</Breadcrumb>
      </Breadcrumbs>
    </>
  ),
  tree: () => (
    <>
      <Tree aria-label="Places" defaultExpanded="all">
        <TreeItem value="house" title="House">
          <TreeItem value="kitchen" title="Kitchen" />
          <TreeItem value="study" title="Study" />
        </TreeItem>
        <TreeItem value="garden" title="Garden" />
      </Tree>
      <Tree aria-label="Places" defaultExpanded="all">
        <TreeItem value="item" title="Title" />
      </Tree>
    </>
  ),
  spinner: () => <Spinner>Loading…</Spinner>,
  "filter bar": () => (
    <>
      <FilterBar label="Filters" />
      <FilterBar label="Filters">
        <div style={{ width: 120, height: 32 }} />
        <div style={{ width: 120, height: 32 }} />
      </FilterBar>
    </>
  ),
  actions: () => (
    <ButtonActions
      items={[
        { label: "Edit", variant: "solid" },
        { label: "Duplicate" },
        { label: "Archive" },
      ]}
    />
  ),
  disclosure: () => (
    <Disclosure summary="What it is about." label="Details">
      What few people need.
    </Disclosure>
  ),
  "stat group": () => (
    <StatGroup aria-label="Overview">
      <div style={{ width: 150, height: 32 }} />
      <div style={{ width: 150, height: 32 }} />
      <div style={{ width: 150, height: 32 }} />
    </StatGroup>
  ),
  meter: () => <Meter label="Storage" value={42} valueText="42 of 100 GB" />,
  "bar list": () => (
    <BarList
      aria-label="Assets by type"
      items={[
        { label: "Laptop", value: 24 },
        { label: "Monitor", value: 16 },
        { label: "Phone", value: 5 },
      ]}
    />
  ),
  "input fields": () => (
    <div style={column}>
      <NumberField label="Quantity" />
      <DateField label="Date" />
      <TimeField label="Time" />
      <DateTimeField label="Date and time" />
      <FileField label="File" />
    </div>
  ),
  alerts: () => (
    <div style={column}>
      <Alert title="A new version is ready">Reload the page to get it.</Alert>
      <Alert title="A new version is ready" tone="danger">
        {long}
      </Alert>
    </div>
  ),
  list: () => (
    <>
      <List aria-label="Members">
        <ListItem title="Mina" description="mina@example.com" />
        <ListItem title="Alex" description="alex@example.com" />
        <ListItem title="Noor" description="noor@example.com" />
      </List>
      <List aria-label="Members" size="compact" dividers>
        <ListItem title="Mina" />
      </List>
    </>
  ),
  "media card": () => (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        gap: 8,
      }}
    >
      <MediaCard title="Title" description="Say what this is." />
      <MediaCard title="Title" description="Say what this is." />
    </div>
  ),
  "page header": () => (
    <PageHeader title="Page" description="Say what this page is for." />
  ),
  "field rows": () => (
    <div style={column}>
      <SwitchField label="Setting" checked={false} onChange={nothing} />
      <CheckboxField label="Option" />
    </div>
  ),
  "setting section": () => (
    <>
      <SettingSection title="Contact" description="How we reach you.">
        <FormField label="Email">
          <input type="email" />
        </FormField>
      </SettingSection>
      <SettingSection title="Contact" description="How we reach you.">
        <SwitchField label="Setting" checked={false} onChange={nothing} />
      </SettingSection>
    </>
  ),
  "danger zone": () => (
    <>
      <DangerZone title="Danger zone">
        <DangerZoneRow
          label="Delete this workspace"
          description="Its projects are deleted with it. This cannot be undone."
          action={
            <Button type="button" variant="outline">
              Delete
            </Button>
          }
        />
      </DangerZone>
      <DangerZone title="Danger zone">
        <DangerZoneRow label="Delete this workspace" />
      </DangerZone>
    </>
  ),
  "split layout": () => (
    <div style={{ height: 80 }}>
      <SplitLayout
        node={{ kind: "pane", id: "main" }}
        renderPane={(id) => id}
        onResize={nothing}
      />
    </div>
  ),
};
