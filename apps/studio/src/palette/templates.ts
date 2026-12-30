/**
 * What a new screen starts with. Nox components with fixed properties and native inputs, so that
 * the same text can also be pasted into a screen that is empty.
 */
export type Template = {
  id: string;
  label: string;
  description: string;
  /** What a palette item with this name has. */
  glyph: string;
  jsx: string;
};

const metric = (label: string, value: string, change: string) =>
  `<Stack gap="xs" padding="lg" radius="lg" background="surface">
  <Text variant="caption">${label}</Text>
  <Text variant="title">${value}</Text>
  <Text variant="muted">${change}</Text>
</Stack>`;
const row = (name: string, owner: string, status: string) =>
  `<TableRow>
  <TableCell>${name}</TableCell>
  <TableCell>${owner}</TableCell>
  <TableCell>${status}</TableCell>
</TableRow>`;
const indented = (parts: readonly string[], by: number) =>
  parts.join("\n").replace(/^/gm, " ".repeat(by));

export const templates: readonly Template[] = [
  {
    id: "blank",
    label: "Blank",
    description: "An empty Stack",
    glyph: "Stack",
    jsx: `<Stack gap="md" padding="lg"></Stack>`,
  },
  {
    id: "form",
    label: "Form",
    description: "Labeled fields and actions",
    glyph: "Form",
    jsx: `<Stack as="form" gap="lg" padding="lg" maxWidth={640}>
  <Text variant="title" as="h1">
    New project
  </Text>
  <Form as="fieldset">
    <FormField label="Name">
      <input name="name" />
    </FormField>
    <FormField label="Email">
      <input name="email" type="email" />
    </FormField>
    <FormField label="Notes" fullWidth>
      <textarea name="notes" rows={3} />
    </FormField>
  </Form>
  <Stack direction="row" justify="end" gap="sm">
    <Button type="button" variant="outline">
      Cancel
    </Button>
    <Button type="submit" variant="solid">
      Save
    </Button>
  </Stack>
</Stack>`,
  },
  {
    id: "list",
    label: "List",
    description: "A table of records",
    glyph: "Table",
    jsx: `<Stack gap="lg" padding="lg">
  <Stack direction="row" align="center" gap="sm">
    <Text id="projects" variant="title" as="h1" width="fill">
      Projects
    </Text>
    <Button type="button" variant="solid">
      Add project
    </Button>
  </Stack>
  <Table aria-labelledby="projects">
    <TableHeader>
      <TableRow>
        <TableHead>Name</TableHead>
        <TableHead>Owner</TableHead>
        <TableHead>Status</TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
${indented([row("Atlas", "Lin Park", "Active"), row("Beacon", "Noor Aziz", "Active"), row("Cinder", "Sam Rivera", "Archived")], 6)}
    </TableBody>
  </Table>
</Stack>`,
  },
  {
    id: "dashboard",
    label: "Dashboard",
    description: "Figures and progress",
    glyph: "Grid",
    jsx: `<Stack gap="lg" padding="lg">
  <Text variant="title" as="h1">
    Overview
  </Text>
  <Grid columns={3} gap="md">
${indented([metric("Visitors", "12,480", "Up 8% this week"), metric("Orders", "342", "Up 3% this week"), metric("Returns", "9", "Down 2 this week")], 4)}
  </Grid>
  <Stack gap="md" padding="lg" radius="lg" background="surface">
    <Text variant="heading" as="h2">
      Goals
    </Text>
    <Text>Orders this month</Text>
    <Progress aria-label="Orders this month" value={68} />
    <Text>New customers</Text>
    <Progress aria-label="New customers" value={41} />
  </Stack>
</Stack>`,
  },
];

const record = (name: string, owner: string, status: string) =>
  `<tr>
  <td>${name}</td>
  <td>${owner}</td>
  <td>${status}</td>
</tr>`;
const figure = (label: string, value: string, change: string) =>
  `<section>
  <h2>${label}</h2>
  <p>${value}</p>
  <p>${change}</p>
</section>`;
/** The same for an app without Nox. How they look is up to the style sheets of the app. */
const plain: Readonly<Record<string, Partial<Template>>> = {
  blank: { description: "An empty main element", jsx: "<main></main>" },
  form: {
    jsx: `<main>
  <h1>New project</h1>
  <p>
    <label>
      Name
      <input name="name" />
    </label>
  </p>
  <p>
    <label>
      Email
      <input name="email" type="email" />
    </label>
  </p>
  <button type="button">Save</button>
</main>`,
  },
  list: {
    jsx: `<main>
  <h1>Projects</h1>
  <button type="button">Add project</button>
  <table>
    <thead>
      <tr>
        <th>Name</th>
        <th>Owner</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
${indented([record("Atlas", "Lin Park", "Active"), record("Beacon", "Noor Aziz", "Active"), record("Cinder", "Sam Rivera", "Archived")], 6)}
    </tbody>
  </table>
</main>`,
  },
  dashboard: {
    description: "Figures",
    jsx: `<main>
  <h1>Overview</h1>
${indented([figure("Visitors", "12,480", "Up 8% this week"), figure("Orders", "342", "Up 3% this week"), figure("Returns", "9", "Down 2 this week")], 2)}
</main>`,
  },
};
const plainTemplates = templates.map((t) => ({ ...t, ...plain[t.id] }));
/** What a screen of the app can start with. */
export const templatesFor = (nox: boolean) =>
  nox ? templates : plainTemplates;

/** The name of a file, without its extension, for what somebody calls a screen. */
export function fileNameFor(name: string) {
  const given = name.trim().replace(/\.tsx$/i, "");
  if (/^[A-Za-z0-9][\w.-]*$/.test(given)) return given;
  return given
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[’']/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_.]+/g, "-")
    .replace(/^[-_.]+|[-_.]+$/g, "");
}

/** The name of the component in a file. */
export function componentIn(file: string) {
  const words = file.replace(/\.tsx$/i, "").split(/[^A-Za-z0-9]+/);
  const name = words.map((w) => w.slice(0, 1).toUpperCase() + w.slice(1));
  const joined = name.join("");
  return /^[A-Z]/.test(joined) ? joined : `Screen${joined}`;
}

/** A file in the way another file of the project is written. */
export function sourceOf(jsx: string, component: string, like = "") {
  const tabs = /^\t/m.test(like);
  const unit = tabs
    ? "\t"
    : " ".repeat(
        Math.min(4, Math.max(2, /^( +)\S/m.exec(like)?.[1].length ?? 2)),
      );
  const quote = /\bfrom\s*'/.test(like) ? "'" : '"';
  const end = /\bfrom\s*["'][^"']*["']\s*(?!;)$/m.test(like) ? "" : ";";
  const indent = (text: string, depth: number) =>
    text
      .split("\n")
      .map((line) => {
        const blanks = /^ */.exec(line)![0].length;
        return line && unit.repeat(depth + blanks / 2) + line.slice(blanks);
      })
      .join("\n");
  const names = [
    ...new Set([...jsx.matchAll(/<([A-Z]\w*)/g)].map((m) => m[1])),
  ];
  names.sort();
  const from = `from ${quote}@lesomnus/nox${quote}${end}`;
  const line = `import { ${names.join(", ")} } ${from}`;
  const imports =
    line.length <= 80
      ? line
      : `import {\n${names.map((name) => `${unit}${name},\n`).join("")}} ${from}`;
  const shown = jsx.includes("\n")
    ? `${unit}return (\n${indent(jsx, 2)}\n${unit})${end}`
    : `${unit}return ${jsx}${end}`;
  return `${names.length ? `${imports}\n\n` : ""}export default function ${component}() {\n${shown}\n}\n`;
}
