import { readFileSync } from "node:fs";
import { format } from "prettier";
import { expect, it } from "vitest";
import type { Format } from "./style";

// Only the Rust engine writes this code, so its recorded output is what can be compared here.
type Case = {
  name: string;
  source: string;
  format?: Format;
  expect: { output?: string };
};
const { sources, cases } = JSON.parse(
  readFileSync("apps/studio/fixtures/engine/code/cases.json", "utf8"),
) as { sources: Record<string, string>; cases: Case[] };
const pretty = (source: string, settings?: Format) =>
  format(source, { parser: "typescript", ...settings });

const written = cases.filter(
  (c) => /^(connect|insert|layout):/.test(c.name) && c.expect.output,
);
it("has something to compare", () => expect(written.length).toBeGreaterThan(8));
it.each(written)("Prettier agrees with $name", async (c) => {
  const source = sources[c.source] ?? c.source;
  // A source that was not formatted before stays that way.
  if ((await pretty(source, c.format)) !== source) return;
  expect(await pretty(c.expect.output!, c.format)).toBe(c.expect.output);
});
it("has mostly formatted sources", async () => {
  const wide = written.filter((c) => c.source === "wide" && !c.format);
  expect(wide.length).toBeGreaterThan(5);
  expect(await pretty(sources.wide)).toBe(sources.wide);
});
