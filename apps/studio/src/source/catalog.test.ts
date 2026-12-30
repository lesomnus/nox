import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { catalogData } from "../../../../tooling/catalog/data";

it("has an up-to-date catalog.json", () => {
  const saved = JSON.parse(
    readFileSync("tooling/catalog/catalog.json", "utf8"),
  );
  // Order matters: it decides the order of the properties in the inspector.
  expect(
    JSON.stringify(saved),
    "Run node tooling/catalog/export.ts and commit the result.",
  ).toBe(JSON.stringify(catalogData()));
});
