import { readFileSync, writeFileSync } from "node:fs";
import { format } from "prettier";
import { afterAll, describe, expect, it } from "vitest";
import { run, type Case } from "./conformance";

// The Rust engine runs the same file. Set UPDATE_ENGINE_CASES=1 to record new expectations, then review the diff.
const path = "apps/studio/fixtures/engine/cases.json";
const update = !!process.env.UPDATE_ENGINE_CASES;
const cases: Case[] = JSON.parse(readFileSync(path, "utf8"));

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
