import { readFileSync, writeFileSync } from "node:fs";
import { format } from "prettier";
import { afterAll, describe, expect, it } from "vitest";
import type { Model } from "../../../../tooling/catalog";
import { applyBatch, applyCommand, type SourceCommand } from "./commands";
import { EditError } from "./error";
import { inspect } from "./tsx";

// The Rust engine runs the same file. Set UPDATE_ENGINE_CASES=1 to record new expectations, then review the diff.
type Case = {
  name: string;
  source: string;
  command?: SourceCommand;
  commands?: SourceCommand[];
  expect?: unknown;
  expectModel?: unknown;
  expectPreview?: string | null;
};
const path = "apps/studio/fixtures/engine/cases.json";
const update = !!process.env.UPDATE_ENGINE_CASES;
const cases: Case[] = JSON.parse(readFileSync(path, "utf8"));

function outcome(run: () => object) {
  try {
    return run();
  } catch (e) {
    if (e instanceof EditError) return { error: true, code: e.code };
    throw e;
  }
}

// Fields without a value or a lock only repeat the catalog.
const summary = ({ layers }: Model) => ({
  layers: layers.map(({ opening: _, fields, ...layer }) => ({
    ...layer,
    fields: fields
      .filter((f) => f.value !== undefined || f.locked !== undefined)
      .map(({ name, value, locked }) => ({ name, value, locked })),
  })),
});

function run(c: Case) {
  const { command, commands, source } = c;
  if (command)
    return {
      expect: outcome(() => ({ output: applyCommand(source, command) })),
    };
  if (commands)
    return {
      expect: outcome(() => {
        const { source: output, nodes } = applyBatch(source, commands);
        return { output, nodes };
      }),
    };
  const file = inspect(source);
  return "expectModel" in c
    ? { expectModel: summary(file.model) }
    : { expectPreview: file.preview() };
}

describe("engine conformance", () => {
  it.each(cases)("$name", (c) => {
    const actual = JSON.parse(JSON.stringify(run(c)));
    if (update) Object.assign(c, actual);
    expect(c).toMatchObject(actual);
    expect(Object.values(actual)).toEqual(
      Object.keys(actual).map((key) => c[key as keyof Case]),
    );
  });
  it("covers every case with a unique name", () => {
    expect(cases.length).toBeGreaterThan(80);
    expect(new Set(cases.map((c) => c.name)).size).toBe(cases.length);
  });
  afterAll(async () => {
    if (update)
      writeFileSync(
        path,
        await format(JSON.stringify(cases), { parser: "json" }),
      );
  });
});
