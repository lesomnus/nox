import { expect, it } from "vitest";
import { missingExport } from "./explain";

it("reads the name and the module from what browsers say", () => {
  const known = { module: "/src/row.tsx", name: "Row" };
  for (const message of [
    "The requested module '/src/row.tsx' does not provide an export named 'Row'",
    'The requested module "http://screen.localhost:6010/src/row.tsx" doesn\'t provide an export named: "Row"',
  ])
    expect(missingExport(message)).toEqual(known);
  expect(
    missingExport("Importing binding name 'Row' is not found."),
  ).toMatchObject({ name: "Row" });
  expect(missingExport("Row is not defined")).toBeUndefined();
});
