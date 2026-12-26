import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { noProject } from "../../../tooling/catalog";
import { Homes, statementsOf, tagsOf } from "./component-home";

const root = mkdtempSync(join(tmpdir(), "nox-homes-"));
const put = (files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(root, name), text);
};
afterAll(() => rmSync(root, { recursive: true }));
put({
  "card.tsx": `export function Card() { return <p />; }
function Quiet() { return <Card />; }
export default Quiet;`,
  "row.tsx": `const Row = () => null;\nexport { Row as Line };`,
  "index.ts": `export * from "./row";\nexport { Card as Panel, default as Quiet } from "./card";`,
  "home.tsx": `import type { Card as Kind } from "./card";
import Still, { Card } from "./card";
import * as UI from "./index.js";
import { Panel, type Line as Never } from ".";
import { Stack } from "@lesomnus/nox";
// <Card /> in a comment
const [a] = useState<Card>(null);
export const Home = () => <><Card /><Card>x</Card><Panel /><Still /><UI.Line /><Stack /></>;`,
});
const homes = () => new Homes(root, noProject);

describe("where a component is", () => {
  it.each([
    ["Card", { path: "card.tsx", name: "Card" }],
    ["Panel", { path: "card.tsx", name: "Card" }],
    ["Still", { path: "card.tsx", name: "default" }],
    ["UI.Line", { path: "row.tsx", name: "Line" }],
    ["Stack", undefined],
    ["Kind", undefined],
    ["Home", undefined],
  ])("finds %s", async (name, home) =>
    expect(await homes().of("home.tsx", name)).toEqual(home),
  );
  it("counts the uses in other files, whatever they call it", async () => {
    expect(await homes().uses({ path: "card.tsx", name: "Card" })).toEqual([
      { path: "home.tsx", count: 3, name: "Card" },
    ]);
    expect(await homes().uses({ path: "row.tsx", name: "Line" })).toEqual([
      { path: "home.tsx", count: 1, name: "UI.Line" },
    ]);
  });
});
it("reads imports without types", () => {
  expect(
    statementsOf(`import React, { memo as M, type FC } from 'react';
import type { X } from "./x";
export type { Y } from "./y";
import "./style.css";`),
  ).toEqual([
    {
      kind: "import",
      from: "react",
      names: [
        { imported: "default", local: "React" },
        { imported: "memo", local: "M" },
      ],
    },
  ]);
});
it("does not take types for elements", () => {
  expect(
    tagsOf("f<Card>(); <Card/>; <Cards />; a <Card x />").get("Card"),
  ).toBe(2);
});
