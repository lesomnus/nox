import { expect, it } from "vitest";
import type { Layer } from "../../../../tooling/catalog";
import { found } from "./aside";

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
