import { expect, it } from "vitest";
import type { Layer } from "../../../../tooling/catalog";
import { carried, found } from "./aside";

const layer = (id: string, name: string, opening = `<${name}>`) =>
  ({ id, name, opening }) as Layer;
const layers = [
  layer("n0", "Stack"),
  layer("n1", "Text"),
  layer("n2", "Text"),
  layer("n3", "Box", "<Box padding={4}>"),
];

it("finds a layer again in a file that changed meanwhile", () => {
  const box = { id: "n1", name: "Box", opening: "<Box padding={4}>" };
  expect(found(layers, box, false)).toEqual(["n3"]);
  // Two are alike, and one of them has the ID.
  const text = { id: "n2", name: "Text", opening: "<Text>" };
  expect(found(layers, text, false)).toEqual(["n2"]);
  expect(found(layers, { ...text, id: "n0" }, false)).toEqual([]);
  expect(found(layers, { ...text, opening: "<Text x>" }, false)).toEqual([]);
});
it("trusts the ID in the same file, and nothing that is not one", () => {
  const kept = { id: "n1", name: "x", opening: "" };
  expect(found(layers, kept, true)).toEqual(["n1"]);
  expect(found(layers, { ...kept, id: "n9" }, true)).toEqual([]);
  for (const other of [null, "n1", { id: 1 }, {}])
    expect(found(layers, other, true)).toEqual([]);
});

it("knows a layer again that an undo brings back", () => {
  const start = {
    revision: "a",
    locked: ["n1", "n2"],
    hidden: ["n2"],
    gone: [],
  };
  // Without n1, what is behind it has other IDs.
  const without = carried(start, "b", (id) => (id === "n1" ? "" : "n1"));
  expect(without).toEqual({
    ...{ locked: ["n1"], hidden: ["n1"] },
    gone: [{ list: "locked", id: "n1", revision: "a" }],
  });
  const later = carried({ revision: "b", ...without }, "c", (id) => id);
  expect(later.gone).toHaveLength(1);
  const back = carried({ revision: "c", ...later }, "a", () => "n2");
  expect(back).toEqual({ locked: ["n2", "n1"], hidden: ["n2"], gone: [] });
});
