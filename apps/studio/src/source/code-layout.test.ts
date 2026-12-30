import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { random, settings } from "./conformance";
import {
  around,
  difference,
  element,
  imports,
  nested,
  pretty,
  stable,
  type Random,
} from "./screens";
import type { Format } from "./style";
import { inspect } from "./tsx";

// The commands for code are only in the Rust engine. It records what it writes for these random
// screens, and Prettier is the judge here. To make new ones, or more with EDITS and SEED:
//   UPDATE_CODE_LAYOUT=1 npx vitest run code-layout
//   UPDATE_CODE_LAYOUT=1 cargo test -p nox-studio-engine --test code layout
//   npx vitest run code-layout
type Case = {
  source: string;
  format: Format;
  command: Record<string, unknown>;
  /** Missing if the engine refuses the command. */
  output?: string;
};
const file =
  process.env.CODE_LAYOUT ?? "apps/studio/fixtures/engine/code/layout.json";

// Code that is too long for a line only gets another layout if it is a value or a handler with one
// call, so nothing else here is that long.
const attributes = [
  ["onClick", "() => setEditing(true)"],
  ["onClick", "(event) => rename(event.currentTarget.value, 12)"],
  ["onClick", "() => window.location.assign('/orders/of/this/month/and/one')"],
  ["onClick", "save"],
  ["onClick", "() => {\n  save();\n  close();\n}"],
  ["title", "nameOfTheOrderThatIsOpen"],
  ["title", "names[0] ?? 'Nobody'"],
  ["hidden", "true"],
  ["hidden", "!open"],
  ["style", "{ color: 'red', padding: 4 }"],
  ["data-orders", "[1, 2, 3]"],
  ["data-orders", "orders.length"],
  ["data-order", "{ id: 12, name: 'The first one', price: { of: 1, to: 2 } }"],
  ["aria-label", "`${count} orders`"],
];
async function command(r: Random, source: string, format: Format) {
  const { layers } = inspect(source).model;
  const layer = r.pick(layers);
  const { id } = layer;
  /** Code that somebody formatted at another place. */
  const part = async () => {
    const code = await stable(
      `x = ${r.pick([element, nested])(r, 2)};`,
      format,
    );
    const text = code?.trim().replace(/^x = |;$/g, "") ?? "<Text>One</Text>";
    const inner = text.startsWith("(") ? text.slice(1, -1).trim() : text;
    return inner.replaceAll(/\n(?: {2}|\t)/g, "\n");
  };
  const [name, value] = r.pick(attributes);
  const code = (await stable(`x = ${value};`, { ...format, printWidth: 200 }))!
    .trim()
    .replace(/^x = |;$/g, "");
  const names = ["Dialog", "DialogHeader", "Button", "Table", "useToast"];
  return r.pick([
    async () => ({ type: "set_attribute", id, name, code }),
    async () => ({ type: "set_attribute", id, name, code }),
    async () => ({
      type: "remove_attribute",
      id,
      name: r.pick(["gap", "title", "onClick", "style", "direction", "below"]),
    }),
    async () => ({
      type: "insert_jsx",
      id,
      code: await part(),
      ...(r.below(2) && { index: r.below(2) }),
    }),
    async () => ({ type: "replace_range", range: id, code: await part() }),
    async () => ({
      type: "add_import",
      module: r.pick(["@lesomnus/nox", "@lesomnus/nox", "react", "./list"]),
      ...r.pick([
        { name: r.pick(names) },
        { name: r.pick(names), type_only: true },
        { name: "default", alias: "TheListOfOrders" },
        { name: "*", alias: "Lists" },
      ]),
    }),
    async () => ({
      type: "remove_import",
      module: "@lesomnus/nox",
      name: r.pick(["Table", "Tabs"]),
    }),
  ])();
}

const heads = [
  imports,
  imports,
  `import React from "react";\nimport { Stack, Text, Grid, Image, Box, Table, PageToolbar } from "@lesomnus/nox";\n`,
  `import { Stack, Text, Table, Tabs } from "@lesomnus/nox";\nimport { useStateOfTheOrders, useOrders, all } from "./list";\n`,
];
async function make(seed: number): Promise<Case | undefined> {
  const r = random(seed * 104_729);
  const format =
    seed % 3 ? { printWidth: r.pick([80, 80, 100]) } : settings(seed);
  const code = r.pick(heads) + r.pick(around)(r.pick([element, nested])(r, 0));
  const source = await stable(code, format);
  if (!source || source.length > 4000 || !inspect(source).model.layers.length)
    return;
  return { source, format, command: await command(r, source, format) };
}

if (process.env.UPDATE_CODE_LAYOUT) {
  const [from, count] = [process.env.SEED ?? 0, process.env.EDITS ?? 120];
  it("makes new screens", async () => {
    const cases: Case[] = [];
    for (let i = 0; i < +count; i++) {
      const made = await make(+from + i);
      if (made) cases.push(made);
    }
    writeFileSync(file, `${JSON.stringify(cases, null, 1)}\n`);
  }, 600_000);
} else
  it("leaves formatted source formatted", async () => {
    const cases: Case[] = JSON.parse(readFileSync(file, "utf8"));
    const failed: string[] = [];
    const written = cases.filter((c) => c.output !== undefined);
    for (const { source, format, command, output } of written) {
      const wanted = await pretty(output!, format);
      if (wanted !== output)
        failed.push(
          `${JSON.stringify([format, command])}\n${difference(output!, wanted)}\nwas:\n${source}`,
        );
    }
    expect(failed.length, failed.slice(0, 8).join("\n\n")).toBe(0);
    expect(written.length).toBeGreaterThan(cases.length / 2);
  }, 600_000);
