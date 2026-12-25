import { expect, it } from "vitest";
import type { Layer } from "../../../../tooling/catalog";
import { matchLayers } from "./match";

/** Layers from an outline: two spaces per level, a name, and the text after a colon. */
const layers = (outline: string) =>
  outline
    .trim()
    .split("\n")
    .map((line, i) => {
      const [opening, content] = line.trim().split(":");
      return {
        id: `n${i}`,
        name: opening.split(" ")[0],
        opening,
        depth: line.search(/\S/) / 2,
        fields: [{ name: "content", value: content }],
      } as unknown as Layer;
    });
const match = (before: string, after: string) =>
  matchLayers(layers(before), layers(after));

const two = `Stack
  Text:A
  Box
    Text:B`;

it("finds layers after others were added around them", () => {
  const found = match(two, two.replace("  Text:A", "  Text:New\n  Text:A"));
  expect(found.get("n1")).toMatchObject({ to: "n2", same: true, whole: true });
  expect(found.get("n3")).toMatchObject({ to: "n4", same: true });
  // The Stack has other children now, so a place in it means something else.
  expect(found.get("n0")).toMatchObject({
    same: true,
    whole: false,
    placed: false,
  });
});

it("tells a change of a layer from one inside it", () => {
  const found = match(two, two.replace("Text:B", "Text:C"));
  expect(found.get("n3")).toMatchObject({ to: "n3", same: false });
  expect(found.get("n2")).toMatchObject({
    same: true,
    whole: false,
    placed: true,
  });
  expect(match(two, two.replace("Box", "Box gap")).get("n3")!.same).toBe(true);
});

it("does not guess between layers that look the same", () => {
  const cards = "Stack\n  Text:A\n  Text:B\n  Text:B";
  const found = match(cards, "Stack\n  Text:A\n  Text:B");
  expect(found.get("n1")!.same).toBe(true);
  expect(found.get("n2")).toMatchObject({ to: "n2", same: false });
  expect(found.has("n3")).toBe(false);
  // One card is gone and the other changed. Which one is it?
  const rows = "Stack\n  Box a\n    Text:Edit\n  Box b\n    Text:Edit";
  const left = match(rows, "Stack\n  Box c\n    Text:Edit");
  expect([...left.values()].filter((m) => m.same)).toHaveLength(1);
});
