import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, expect, it } from "vitest";
import { describeSurface, type Surface } from "./surface";

const root = resolve(import.meta.dirname, "../..");
let surface: Surface;
beforeAll(() => {
  surface = describeSurface(root);
}, 120_000);

it("exports what the snapshot lists", async () => {
  await expect(
    surface.text,
    "The public API changed. If that is on purpose, run `npm run api:update`, review the diff, " +
      "and describe the change in CHANGELOG.md. docs/contract.md says what counts as breaking.",
  ).toMatchFileSnapshot("surface.txt");
});

it("contains nothing that depends on the machine", () => {
  expect(surface.text).not.toContain(root);
  expect(surface.text).not.toContain("import(");
});

it("is described by docs/contract.md, with every provisional name", () => {
  const contract = readFileSync(resolve(root, "docs/contract.md"), "utf8");
  const [, section] = contract.split("<!-- provisional -->");
  const listed = [...section.matchAll(/`([^`]+)`/g)].map(([, name]) => name);
  const provisional = [...surface.entries.get(".")!]
    .filter(([, file]) => file.startsWith("src/primitives/"))
    .map(([name]) => name);
  expect(listed.sort()).toEqual(provisional.sort());
  for (const entry of surface.entries.keys())
    expect(contract).toContain(`@lesomnus/nox${entry.slice(1)}\``);
});
