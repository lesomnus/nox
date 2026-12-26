import { format } from "prettier";
import { writeFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { applyBatch, type SourceCommand } from "./commands";
import { EditError } from "./error";
import type { Project } from "../../../../tooling/catalog";
import type { Format } from "./style";
import { inspect } from "./tsx";

// An edit of formatted source leaves formatted source. Prettier is the judge.
const pretty = (source: string, settings: Format) =>
  format(source, { parser: "typescript", ...settings });
/** Prettier can change its own output again, which is no fault of an edit. */
async function stable(source: string, settings: Format) {
  let text = await pretty(source, settings);
  for (let i = 0; i < 5; i++) {
    const next = await pretty(text, settings);
    if (next === text) return text;
    text = next;
  }
}

/** The same numbers every time. */
function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const below = (n: number) => Math.floor(next() * n);
  return { below, pick: <T>(all: readonly T[]) => all[below(all.length)] };
}
type Random = ReturnType<typeof random>;

const words =
  "a gap between two lines of text that people read, 한국어 도 있고 &amp; more words".split(
    " ",
  );
const attributes: Record<string, readonly string[]> = {
  Stack: [
    "gap={8}",
    'gap="md"',
    'direction="row"',
    'align="center"',
    'justify="space-between"',
    "padding={16}",
    'width="fill"',
    'background="linear-gradient(90deg, red, blue)"',
    "below={{ width: 480, direction: 'column' }}",
    "below={[{ width: 480, gap: 4 }, { width: 320, gap: 2 }]}",
    "onClick={() => { go(1); }}",
    'onClick={() => window.location.assign("/orders/of/this/month")}',
    "onFocus={() => setTheNameOfTheStateThatIsLong((value) => !value)}",
    "onBlur={(event) => handlers.leave(event.target, open, 12)}",
    "style={{ color: 'red' }}",
    "data={{ 'a-b': 1, c: { d: 2 } }}",
    "render={(item) => item.name}",
  ],
  Text: ['variant="muted"', 'color="primary"', "lines={2}", 'title="It\'s"'],
  Grid: [
    "columns={2}",
    'columns={["1fr", "2fr"]}',
    "gap={8}",
    'rows="auto 1fr"',
    'aria-label="Records of every month"',
  ],
  div: [
    "style={{ color: 'red' }}",
    "style={{ '--gap': 4, color: 'red' }}",
    "style={{\n color: 'red', 'padding': 4 }}",
    'className="card"',
  ],
  PageToolbar: [
    'aria-label="Tools for the page"',
    "actions={<Text>One</Text>}",
    'center={<Stack gap={8}><Text variant="muted">Between</Text><Text>Two</Text></Stack>}',
  ],
  SectionHeading: [
    "title={<Text>A title that is quite long for a heading of this size</Text>}",
    "actions={<PageToolbar center={<Text>Inner</Text>} />}",
  ],
  Image: ["alt=\"A 'quoted' name\"", "src={url}", "width={96}"],
};
/** Text with elements and code in it. */
function prose(r: Random) {
  const text = () =>
    Array.from({ length: 1 + r.below(r.pick([2, 14])) }, () =>
      r.pick([...words, "a", ".", ","]),
    ).join(" ");
  return Array.from(
    { length: 2 + r.below(7) },
    () =>
      r.pick([
        text,
        text,
        text,
        () => `<b>${text()}</b>`,
        () => `<a href="/there" title="${text()}">${text()}</a>`,
        () => "<br />",
        () => "{name}",
        () => '{" "}',
        () => `<i>${text()} <b>${text()}</b></i>`,
      ])() + r.pick(["", " ", " ", "\n"]),
  ).join("");
}
function element(r: Random, depth: number): string {
  const name = depth
    ? r.pick([
        "Stack",
        "Stack",
        "Grid",
        "div",
        "Text",
        "Text",
        "Image",
        "PageToolbar",
        "SectionHeading",
      ])
    : "Stack";
  const attrs = attributes[name].filter(() => !r.below(3));
  const seen = new Set<string>();
  const open = [
    name,
    ...attrs.filter((a) => {
      const key = a.slice(0, a.indexOf("="));
      return !seen.has(key) && seen.add(key);
    }),
  ].join(" ");
  if (name === "Image" || name === "SectionHeading") return `<${open} />`;
  const text = Array.from({ length: 1 + r.below(r.pick([3, 30])) }, () =>
    r.pick(words),
  ).join(" ");
  if (name === "Text")
    return `<${open}>${r.pick([text, text, "{name}", `${text} {name}`, prose(r), prose(r)])}</${name}>`;
  const children = Array.from({ length: depth > 3 ? 0 : r.below(4) }, () => {
    const child = element(r, depth + 1);
    return r.pick([
      child,
      child,
      child,
      `${child}\n\n`,
      `{open && ${child}}`,
      `{items.map((item) => ${child})}`,
      `{open ? ${child} : null}`,
      `{/* note */}${child}`,
    ]);
  });
  return children.length
    ? `<${open}>${children.join("\n")}</${name}>`
    : `<${open} />`;
}
/** Elements around nothing but code, whose lines depend on what is in there. */
function nested(r: Random, depth: number): string {
  const name = r.pick(["Stack", "Grid", "div", "PageToolbar", "Text"]);
  if (depth > 1 + r.below(3)) {
    const leaf = element(r, 4);
    return leaf.startsWith("<Text")
      ? leaf
      : `<Box background="${r.pick(words)} ${r.pick(["", "linear-gradient(90deg, red, blue)"])}" ${r.pick(attributes.Stack)} />`;
  }
  const child = nested(r, depth + 1);
  const code = r.pick([
    `{open && ${child}}`,
    `{open && ${child}}`,
    `{open ? ${child} : null}`,
    `{items.map((item) => ${child})}`,
    `{list.item ?? ${child}}`,
    child,
  ]);
  const attribute = r.pick(["", "", ` ${r.pick(attributes[name])}`]);
  const beside = r.pick([
    "",
    "",
    "",
    "",
    "{name}",
    "Some text ",
    element(r, 4),
  ]);
  return r.pick([
    `<${name}${attribute}>${code}${beside}</${name}>`,
    `<${name}${attribute}>${beside}${code}</${name}>`,
    `<>${code}</>`,
  ]);
}
const around = [
  (jsx: string) => `export default () => ${jsx};`,
  (jsx: string) => `export default function Page() { return ${jsx}; }`,
  (jsx: string) => `const page = ${jsx};`,
  (jsx: string) =>
    `export function Page() { const open = true; return ${jsx}; }`,
];
const values: [string, unknown][] = [
  ["gap", 24],
  ["gap", "10px"],
  ["padding", "lg"],
  ["direction", "row"],
  ["width", "calc(100% - 24px)"],
  ["background", "color-mix(in srgb, red 20%, blue)"],
  ["below", { width: 480, gap: 4, padding: 8 }],
  [
    "below",
    [
      { width: 640, gap: 4 },
      { width: 320, gap: 2 },
    ],
  ],
  ["columns", ["1fr", "minmax(0, 2fr)", 240]],
  ["columns", 3],
  ["title", 'He said "hi" & left'],
  ["aria-label", 'It\'s a "both" kind'],
  ["variant", "body"],
  ["lines", 3],
  ["data-nox-name", "A name for the layer that is rather long to read"],
  ["content", "Short"],
  [
    "content",
    "A longer text that has to go on more than one line, since it does not fit into the width of a line.",
  ],
];
/** A component of the app, with code that no other edit writes. */
const projectWith = (template: string): Project => ({
  aliases: [],
  components: [
    {
      ...{ id: "/list#List", name: "List", export: "List" },
      ...{ modules: ["/list"], from: "/list", container: false, text: false },
      ...{ fields: [], template },
    },
  ],
});
const template =
  "<{tag} render={(item) => item.name} sort={async (all) => all} data={{ 'a': 1, 'b': { 'c-d': 2, e: 3 } }} onClose={() => {}} />";
const project = projectWith(template);
/** Without settings nobody knows how the code has to look, so it stays as it is. */
const plain = projectWith(
  template.replace(/'([ab])'/g, "$1").replaceAll("'", '"'),
);
function command(r: Random, source: string): SourceCommand {
  const { layers } = inspect(source).model;
  const layer = r.pick(layers);
  const { id, scope } = layer;
  const other = r.pick(layers).id;
  const index = r.pick([undefined, 0, 1]);
  const field = layer.fields.length ? r.pick(layer.fields).name : "gap";
  const [name, value] = r.pick(values);
  return r.pick<SourceCommand>([
    { type: "set", id, name, value: value as never, scope },
    { type: "set", id, name, value: value as never, scope },
    { type: "unset", id, name: field, scope },
    {
      type: "set",
      ...{ id, name: "style", scope },
      path: [r.pick(["color", "gap", "fontWeight"])],
      value: "inherit" as never,
    },
    { type: "set", id, name: "style", path: ["paddingTop"], value: 12, scope },
    { type: "unset", id, name: "style", path: ["color"], scope },
    { type: "insert", id, name: "/list#List", index, scope },
    {
      type: "insert",
      id,
      name: r.pick(["Text", "Tabs", "ValueMenu", "Grid", "FormField"]),
      index,
      scope,
    },
    {
      type: "insert",
      id,
      name: r.pick(["Text", "Tabs", "Grid"]),
      slot: r.pick(["actions", "center", "title"]),
      scope,
    },
    {
      type: "reparent",
      id,
      parent: other,
      slot: r.pick(["actions", "center"]),
      scope,
    },
    {
      type: "paste",
      id,
      slot: "center",
      source: "<Text>One</Text><Text>Two</Text>",
      scope,
    },
    { type: "remove", id, scope },
    { type: "duplicate", id, scope },
    { type: "reparent", id, parent: other, index, scope },
    { type: "wrap", id, name: r.pick(["Box", "nox.preset.split"]), scope },
    { type: "unwrap", id, scope },
    { type: "retag", id, name: r.pick(["Stack", "Grid"]), scope },
    { type: "move", id, to: other, scope },
    {
      type: "paste",
      id,
      source: '<Text variant="muted" color="primary">Pasted text</Text>',
      index,
      scope,
    },
  ]);
}

const imports =
  'import { Stack, Text, Grid, Image, Box, PageToolbar, SectionHeading } from "@lesomnus/nox";\n';
/** The lines from the first that differ to the last. */
function difference(is: string, wanted: string) {
  const [a, b] = [is, wanted].map((text) => text.split("\n"));
  const start = a.findIndex((line, i) => line !== b[i]);
  let same = 0;
  while (same < Math.min(a.length, b.length) - start) {
    if (a.at(-1 - same) !== b.at(-1 - same)) break;
    same++;
  }
  const part = (lines: string[]) =>
    lines
      .slice(Math.max(0, start - 3), lines.length - Math.max(0, same - 3))
      .join("\n");
  return `is:\n${part(a)}\nPrettier:\n${part(b)}`;
}
async function check(seed: number, given?: Format, of = element) {
  const r = random(seed * 7919);
  const width = r.pick([80, 80, 100]);
  const format = given ?? { printWidth: width };
  const code = imports + r.pick(around)(of(r, 0));
  const source = await stable(code, format);
  if (source === undefined) return false;
  const step = command(r, source);
  let output: string;
  const options = {
    file: "screen.tsx",
    format,
    project: given ? project : plain,
  };
  const dump = (expect: unknown) =>
    dumped.push({
      name: `${seed} ${JSON.stringify(format)}`,
      source,
      options,
      command: step,
      expect,
    });
  try {
    ({ source: output } = applyBatch(source, [step], options));
  } catch (e) {
    if (e instanceof EditError) {
      dump({
        ...{ error: true, code: e.code },
        ...(e.code === "unavailable_component" &&
          !e.message.includes(" added here") && { message: e.message }),
      });
      return false;
    }
    throw e;
  }
  dump({ output });
  const wanted = await pretty(output, format);
  const about = `${seed} ${JSON.stringify([format, step])}\n${source}`;
  expect(output, `${about}\n${difference(output, wanted)}`).toBe(wanted);
  return output !== source;
}

// `DUMP=<file>` keeps every edit as a case for the conformance test of the Rust engine, which
// reads another file with `NOX_ENGINE_CASES`.
const dumped: unknown[] = [];
afterAll(() => {
  if (process.env.DUMP) writeFileSync(process.env.DUMP, JSON.stringify(dumped));
});

/** Any combination of the settings that Studio follows. */
function settings(seed: number): Format {
  const r = random(seed * 104729);
  return {
    printWidth: r.pick([60, 80, 80, 100, 120]),
    tabWidth: r.pick([2, 2, 4, 3]),
    useTabs: r.pick([true, false, false]),
    semi: r.pick([true, false]),
    singleQuote: r.pick([true, false]),
    jsxSingleQuote: r.pick([true, false, false]),
    trailingComma: r.pick(["all", "es5", "none"] as const),
    bracketSpacing: r.pick([true, true, false]),
    bracketSameLine: r.pick([true, false]),
    singleAttributePerLine: r.pick([true, false, false]),
    arrowParens: r.pick(["always", "avoid"] as const),
    objectWrap: r.pick(["preserve", "preserve", "collapse"] as const),
    quoteProps: r.pick(["as-needed", "consistent", "preserve"] as const),
  };
}

/** Checks `EDITS` edits from `SEED` on, and tells of all that differ. */
async function compare(check: (seed: number) => Promise<boolean>) {
  let edits = 0;
  const failed: string[] = [];
  const from = Number(process.env.SEED ?? 0);
  const count = Number(process.env.EDITS ?? 400);
  for (let i = 0; i < count; i++)
    try {
      if (await check(from + i)) edits++;
    } catch (e) {
      failed.push((e as Error).message);
    }
  expect(failed.length, failed.slice(0, 6).join("\n\n")).toBe(0);
  expect(edits).toBeGreaterThan(count / 4);
}

describe("layout", () => {
  it("follows the settings of the project", async () => {
    await compare((seed) => check(seed, settings(seed)));
  }, 600_000);

  it("leaves formatted source formatted", async () => {
    await compare((seed) => check(seed));
  }, 600_000);

  it("joins the lines around code that got shorter", async () => {
    await compare((seed) =>
      check(seed, seed % 2 ? settings(seed) : undefined, nested),
    );
  }, 600_000);
});
