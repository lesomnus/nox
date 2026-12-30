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
        opening: `<${opening}>`,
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

it("tells which attributes of a layer changed", () => {
  const changed = (before: string, after: string, id = "n1") => {
    const found = match(`Stack\n${before}`, `Stack\n${after}`).get(id);
    return found?.changed && [...found.changed].sort();
  };
  const box = '  Box gap={8} on={() => go(["}"])} title="a > b"';
  expect(changed(box, box)).toEqual([]);
  // Another order or other lines are the same attributes.
  const moved = '  Box title="a > b" gap={8} on={() => go(["}"])}';
  expect(changed(box, moved)).toEqual([]);
  expect(changed(box, `${box} wide`)).toEqual(["wide"]);
  expect(changed(box, box.replace("8", "9"))).toEqual(["gap"]);
  expect(changed("  Text a:Old", "  Text a:New")).toEqual(["content"]);
  expect(changed("  Text:Old", "  Text:New")).toEqual(["content"]);
  // The one above was added, so the other one is still the only one in its place.
  const below = "  Badge:x\n  Text a:Old";
  expect(changed(below, `  Text:B\n${below}`, "n2")).toEqual([]);

  // Anything can be in what is spread, and in code that takes a parser to read.
  expect(changed("  Box a {...x}", "  Box a b {...x}")).toEqual(["b"]);
  expect(changed("  Box a {...x}", "  Box a {...y}")).toBeUndefined();
  expect(changed("  Box a b={`}`}", "  Box c b={`}`}")).toBeUndefined();
});

it("does not take another layer in the same place for a changed one", () => {
  const changed = (before: string, after: string, id = "n1") =>
    match(`Stack\n${before}`, `Stack\n${after}`).get(id)?.changed;
  // The first one is gone, and there is a new one at the end.
  expect(changed("  Text:A\n  Text:B", "  Text:B\n  Text:C")).toBeUndefined();
  // Both changed, and could have changed places.
  expect(
    changed("  Text a:A\n  Text a:B", "  Text a:C\n  Text a:D"),
  ).toBeUndefined();
  // Unless something that no other has tells them apart.
  const [one, two] = ["  Text a:A", "  Text b:B"];
  const both = `${one}1\n${two}1`;
  expect(changed(`${one}\n${two}`, both)).toEqual(new Set(["content"]));
  expect(changed(`${one}\n${two}`, `${two}1\n${one}1`)).toBeUndefined();
  // Nothing is left of it but its name.
  expect(changed("  Text a:A", "  Text b:B")).toBeUndefined();
});
