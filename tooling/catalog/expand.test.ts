import { expect, it } from "vitest";
import { expand } from "./expand";
import type { WireModel } from "./model";

const source = "<Bars values={{ mon: 3 }} />";
const model: WireModel = {
  version: 2,
  revision: "r",
  file: "src/page.tsx",
  layers: [
    {
      id: "x0",
      name: "Bars",
      external: true,
      module: "./bars",
      project: "/src/bars#Bars",
      container: false,
      depth: 0,
      line: 1,
      start: 0,
      end: source.length,
      openingEnd: source.length,
      fields: [
        {
          name: "values",
          kind: "object",
          parts: [{ name: "mon", value: 3 }],
          source: "{ mon: 3 }",
        },
        { name: "labels", kind: "object" },
        { name: "rows", kind: "list" },
        { name: "title", kind: "text" },
      ],
    },
  ],
};
const fieldsOf = () =>
  expand(model, source, { lockParts: false }).layers[0].fields;

it("shows the code of a structure that nobody has described yet", () => {
  expect(fieldsOf()).toEqual([
    {
      name: "values",
      kind: "text",
      source: "{ mon: 3 }",
      locked: "{ mon: 3 }",
    },
    { name: "title", kind: "text" },
  ]);
});
