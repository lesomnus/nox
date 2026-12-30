import { expect, it } from "vitest";
import type { Project } from "../../../../tooling/catalog";
import { inspect } from "../source/tsx";
import { readModel } from "./html";
import { bring, importsOf, needsOf } from "./foreign";

const project = {
  components: [],
  aliases: [["@/", "/src/"]] as [string, string][],
};
const source = `import Banner, { Price as Cost } from "../parts/banner";
import type { Never } from "./never";
import { Button, Stack } from "@lesomnus/nox";
import { Chart } from "charts";
export function Shared() { return <p />; }
function Own() { return <p />; }
export default () => (
  <Stack>
    <Cost amount={1}><Banner /><Button type="button" /></Cost>
    <Shared />
    <Own />
    <Chart />
  </Stack>
);
`;
const model = readModel(inspect(source, "src/screens/shop.tsx").wire, source);
const idOf = (name: string) => model.layers.find((l) => l.name === name)!.id;
const needs = (name: string) => needsOf(model, source, project, [idOf(name)]);

it("reads what a file imports, without types", () => {
  expect(
    importsOf(source).map((i) => `${i.local}: ${i.module} ${i.name}`),
  ).toEqual([
    "Banner: ../parts/banner default",
    "Cost: ../parts/banner Price",
    "Button: @lesomnus/nox Button",
    "Stack: @lesomnus/nox Stack",
    "Chart: charts Chart",
  ]);
});

it("imports what a copy needs the way its new file does", () => {
  const { uses } = needs("Cost");
  const text = '<Cost amount={1}><Banner /><Button type="button" /></Cost>';
  const into = `import { Price } from "./banner";\nconst Banner = 1;\n`;
  expect(
    bring(uses, [text], { file: "src/parts/row.tsx", source: into, project }),
  ).toEqual({
    commands: [
      {
        type: "add_import",
        module: "./banner",
        name: "default",
        alias: "Banner2",
      },
      { type: "add_import", module: "@lesomnus/nox", name: "Button" },
    ],
    texts: ['<Price amount={1}><Banner2 /><Button type="button" /></Price>'],
  });
  const other = bring(needs("Chart").uses, ["<Chart />"], {
    file: "a.tsx",
    source: "",
    project,
  });
  expect(other.commands).toEqual([
    { type: "add_import", module: "charts", name: "Chart" },
  ]);
  const alias = `import { X } from "@/x";`;
  const shared = bring(needs("Shared").uses, ["<Shared />"], {
    file: "src/a.tsx",
    source: alias,
    project,
  });
  expect(shared.commands).toMatchObject([
    { module: "@/screens/shop", name: "Shared" },
  ]);
});

it("writes the ending of a module as the file and the app do", () => {
  const { uses } = needs("Cost");
  const modulesFor = (source: string, imports?: Project["imports"]) =>
    bring(uses, ["<Cost />"], {
      ...{ file: "src/parts/row.tsx", source },
      project: { ...project, imports },
    }).commands.map((c) => c.type === "add_import" && c.module);
  const own = 'import { X } from "./x.js";';
  expect(modulesFor(own)).toEqual(["./banner.js", "./banner.js"]);
  const app = { ending: ".js" as const, alias: false };
  expect(modulesFor("", app)).toEqual(["./banner.js", "./banner.js"]);
  expect(modulesFor('import { X } from "./x";', app)).toEqual([
    "./banner",
    "./banner",
  ]);
});

it("says why a component cannot leave its file", () => {
  expect(needs("Own").problem).toBe(
    "Own can only be used in shop.tsx, because that file does not export it.",
  );
});
