import { expect, it } from "vitest";
import type { WireModel } from "../../../../tooling/catalog";
import { noApp } from "../../vite/app";
import { setApp } from "../state/app";
import { forgetModels, modelOf } from "./models";

const source = "<Bars values={{ mon: 3 }} />";
const wire: WireModel = {
  version: 2,
  revision: "r",
  file: "src/page.tsx",
  layers: [
    {
      id: "x0",
      name: "Bars",
      external: true,
      project: "/src/bars#Bars",
      module: "/src/bars",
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
      ],
    },
  ],
};

it("reads a file again when the types of the app arrive after it", () => {
  const field = () => modelOf(wire, source).layers[0].fields[0];
  expect(field().locked).toBe("{ mon: 3 }");
  setApp({
    ...noApp,
    project: {
      aliases: [],
      components: [
        {
          id: "/src/bars#Bars",
          name: "Bars",
          export: "Bars",
          modules: ["/src/bars"],
          from: "/src/bars",
          container: false,
          text: false,
          label: "Bars",
          group: "This project",
          hiddenProps: [],
          presetLabels: [],
          template: "<{tag} />",
          fields: [
            {
              name: "values",
              kind: "object",
              fields: {},
              rest: { kind: "number" },
            },
          ],
        },
      ],
    },
  });
  forgetModels();
  expect(field()).toMatchObject({ kind: "object", rest: { kind: "number" } });
  expect(field().locked).toBeUndefined();
});

it("takes the layers of an answer that knows more", () => {
  const before = { ...wire, revision: "late" };
  const layers = [{ ...wire.layers[0], fields: [], locked: "code" }];
  modelOf({ ...before, layers }, source);
  expect(modelOf(before, source).layers[0].locked).toBeUndefined();
});
