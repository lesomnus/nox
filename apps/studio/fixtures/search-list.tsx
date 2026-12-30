import { useState } from "react";
import {
  Button,
  Icon,
  ListPage,
  PageSearch,
  PageToolbar,
  ResourceLink,
  ResourceTable,
  SegmentedControl,
  Spacer,
  Stack,
  TableCell,
  TableRow,
  Text,
  ValueMenu,
} from "@lesomnus/nox";

const columns = [
  { key: "name", header: "Name", width: 208, grow: true },
  { key: "owner", header: "Owner", width: 112 },
  { key: "status", header: "Status", width: 96 },
];
const initialProjects = [
  { id: "atlas", name: "Atlas", owner: "Lin Park", status: "Active" },
  { id: "beacon", name: "Beacon", owner: "Noor Aziz", status: "Active" },
  { id: "cinder", name: "Cinder", owner: "Lin Park", status: "Archived" },
  {
    id: "delta",
    name: "Delta migration and long-term storage retention review",
    owner: "Sam Rivera",
    status: "Active",
  },
  { id: "ember", name: "Ember", owner: "Noor Aziz", status: "Archived" },
];
const statuses = ["All", "Active", "Archived"].map((value) => ({
  value,
  label: value,
}));

export default function SearchList() {
  const [projects, setProjects] = useState(initialProjects);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("All");
  const [owner, setOwner] = useState("Anyone");
  const owners = [
    "Anyone",
    ...new Set(projects.map((project) => project.owner)),
  ].map((value) => ({ value, label: value }));
  const visible = projects.filter(
    (project) =>
      project.name.toLowerCase().includes(query.toLowerCase()) &&
      (status === "All" || project.status === status) &&
      (owner === "Anyone" || project.owner === owner),
  );
  function addProject() {
    const number = projects.length + 1;
    setProjects([
      ...projects,
      {
        id: `project-${number}`,
        name: `Project ${number}`,
        owner: "Lin Park",
        status: "Active",
      },
    ]);
  }
  return (
    <Stack width={960} maxWidth="100%" height={560} background="canvas">
      <ListPage
        toolbar={
          <PageToolbar
            center={
              <PageSearch
                aria-label="Search projects"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            }
            actions={
              <Button
                type="button"
                variant="toolbar"
                aria-label="Add project"
                onClick={addProject}
              >
                <Icon name="add" />
              </Button>
            }
          >
            <Text variant="subheading">Projects</Text>
          </PageToolbar>
        }
      >
        <Stack
          direction="row"
          align="center"
          wrap
          columnGap="md"
          rowGap="xs"
          paddingX="sm"
          paddingY="sm"
          shrink={0}
        >
          <SegmentedControl
            label="Status"
            size="compact"
            value={status}
            options={statuses}
            onChange={setStatus}
          />
          <Stack direction="row" align="center" gap="xs">
            <Text variant="caption">Owner</Text>
            <ValueMenu
              label="Owner"
              variant="compact"
              value={owner}
              options={owners}
              choose={setOwner}
            />
          </Stack>
          <Spacer />
          <Text variant="caption" role="status">
            {visible.length} projects
          </Text>
        </Stack>
        <ResourceTable
          label="Projects"
          columns={columns}
          empty={visible.length ? null : "No matching projects"}
        >
          {visible.map((project) => (
            <TableRow key={project.id}>
              <TableCell>
                <ResourceLink href={`#${project.id}`}>
                  {project.name}
                </ResourceLink>
              </TableCell>
              <TableCell>{project.owner}</TableCell>
              <TableCell>{project.status}</TableCell>
            </TableRow>
          ))}
        </ResourceTable>
      </ListPage>
    </Stack>
  );
}
