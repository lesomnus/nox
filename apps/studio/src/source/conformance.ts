import { writeFileSync } from "node:fs";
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
import type { Format } from "./style";
import { inspect } from "./tsx";

// What the tests of both engines share.

export type Case = {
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
function outcome(run: () => object) {
  try {
    return run();
  } catch (e) {
    if (e instanceof EditError) {
      const { code, message } = e;
      // The other engine does not say all of the others in the same way.
      const reason =
        ["needs_scope", "invalid_name", "name_taken", "not_siblings"].includes(
          code,
        ) ||
        (code === "invalid_snippet" && message.includes(": ")) ||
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

export function run(c: Case) {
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

// `DUMP=<file>` keeps every edit of a test as a case for the conformance test of the Rust engine,
// which reads another file with `NOX_ENGINE_CASES`.
const dumped: Case[] = [];
export function dump(c: Case) {
  if (process.env.DUMP) dumped.push({ ...c, ...run(c) });
}
export function writeDump() {
  if (process.env.DUMP) writeFileSync(process.env.DUMP, JSON.stringify(dumped));
}

/** The same numbers every time. */
export function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const below = (n: number) => Math.floor(next() * n);
  return { below, pick: <T>(all: readonly T[]) => all[below(all.length)] };
}

/** Any combination of the settings that Studio follows. */
export function settings(seed: number): Format {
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

/** More of them, if the environment asks for that with `FORMATS`. */
export const moreSettings = Array.from(
  { length: Number(process.env.FORMATS ?? 0) },
  (_, i) => settings(i + 1),
);
