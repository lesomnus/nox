import { afterAll, describe, expect, it } from "vitest";
import { applyBatch, type SourceCommand } from "./commands";
import { dump, random, settings, writeDump } from "./conformance";
import { EditError } from "./error";
import type { Project } from "../../../../tooling/catalog";
import {
  around,
  blank,
  difference,
  element,
  imports,
  lists,
  nested,
  pretty,
  stable,
  type Random,
} from "./screens";
import type { Format } from "./style";
import { inspect } from "./tsx";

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
    {
      ...{ type: "class", id, scope },
      add: [r.pick(["shadow-md", "[&>p]:content-['x']", "a"])],
      remove: [r.pick(["a", "gone", "shadow-md"])],
    },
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
      source: '<Text size="sm" weight="bold">Pasted text</Text>',
      index,
      scope,
    },
  ]);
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
  const name = `${seed} ${JSON.stringify(format)}`;
  dump({ name, source, options, command: step });
  try {
    ({ source: output } = applyBatch(source, [step], options));
  } catch (e) {
    if (e instanceof EditError) {
      return false;
    }
    throw e;
  }
  const wanted = await pretty(output, format);
  const about = `${seed} ${JSON.stringify([format, step])}\n${source}`;
  expect(output, `${about}\n${difference(output, wanted)}`).toBe(wanted);
  return output !== source;
}

afterAll(writeDump);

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

  it("formats a screen that starts as one line", async () => {
    await compare((seed) =>
      check(seed, seed % 2 ? settings(seed) : undefined, blank),
    );
  }, 600_000);

  it("joins the lines around code that got shorter", async () => {
    await compare((seed) =>
      check(seed, seed % 2 ? settings(seed) : undefined, nested),
    );
  }, 600_000);

  it("breaks the arguments of a call that has no room in its braces", async () => {
    await compare((seed) => {
      const width = { printWidth: 36 + (seed % 30) };
      return check(seed, { ...settings(seed), ...width }, lists);
    });
  }, 600_000);
});
