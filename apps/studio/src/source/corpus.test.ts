import { readFileSync, writeFileSync } from "node:fs";
import { format } from "prettier";
import { afterAll, describe, expect, it } from "vitest";
import type { WireModel } from "../../../../tooling/catalog";
import {
  applyBatch,
  applyCommand,
  extractFile,
  type SourceCommand,
  type SourceOptions,
} from "./commands";
import { EditError } from "./error";
import { inspectSheet, isSheet } from "./sheet";
import { inspect } from "./tsx";

// The Rust engine runs the same file. Set UPDATE_ENGINE_CASES=1 to record new expectations, then review the diff.
type Case = {
  name: string;
  source: string;
  /** The settings of the app, besides the file. */
  options?: SourceOptions;
  command?: SourceCommand;
  commands?: SourceCommand[];
  expect?: unknown;
  expectModel?: unknown;
  expectPreview?: string | null;
  expectComponents?: unknown;
  /** The new file that an `extract` with a module is about. */
  expectFile?: unknown;
};
const path = "apps/studio/fixtures/engine/cases.json";
const update = !!process.env.UPDATE_ENGINE_CASES;
const cases: Case[] = JSON.parse(readFileSync(path, "utf8"));

function outcome(run: () => object) {
  try {
    return run();
  } catch (e) {
    if (e instanceof EditError) {
      const { code, message } = e;
      // Only the reasons of HTML are the same in both engines.
      const reason =
        code === "needs_scope" ||
        (code === "unavailable_component" && !/ added here/.test(message));
      return { error: true, code, ...(reason && { message }) };
    }
    throw e;
  }
}

const summary = ({ layers, problems, empty }: WireModel) => ({
  layers,
  problems,
  empty,
});

function run(c: Case) {
  const { command, commands, source, options } = c;
  if ("expectFile" in c && command?.type === "extract")
    return {
      expectFile: outcome(() => ({
        output: extractFile(source, command, options),
      })),
    };
  if (command)
    return {
      expect: outcome(() => ({
        output: applyCommand(source, command, options),
      })),
    };
  if (commands)
    return {
      expect: outcome(() => {
        const { source: output, nodes } = applyBatch(source, commands, options);
        return { output, nodes };
      }),
    };
  if (isSheet(options?.file))
    return {
      expectModel: summary(inspectSheet(source, options!.file!, "").wire),
    };
  const file = inspect(source, options?.file, options);
  if ("expectComponents" in c)
    return { expectComponents: file.wire.components ?? [] };
  return "expectModel" in c
    ? { expectModel: summary(file.wire) }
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
