import { describe, expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { attributeLine } from "./source";
import { followLayer, newLayer, stageMove } from "./tree";

const source = `import { Box, Stack, Text } from "@lesomnus/nox";
export default () => (
  <Stack
    gap={8}
  >
    <Stack />
    <Stack><Text>A</Text></Stack>
    <Box><Stack><Stack>B</Stack></Stack></Box>
  </Stack>
);
`;
const layersOf = (text: string) => inspect(text).model.layers;

describe("source positions", () => {
  it("gives the range of a layer and the line of an attribute", () => {
    const layers = layersOf(source);
    const { start, end } = layers[4];
    expect(source.slice(start, end)).toBe(
      "<Box><Stack><Stack>B</Stack></Stack></Box>",
    );
    expect(attributeLine(layers[0], "gap")).toBe(4);
  });
});

describe("layer order", () => {
  it("moves a subtree past a sibling with children", () => {
    const layers = layersOf(source);
    const ids = (from: string, to: string) =>
      stageMove(layers, from, to).next.map((l) => l.id);
    expect(ids("n1", "n2")).toEqual(["n0", "n2", "n3", "n1", "n4", "n5", "n6"]);
    expect(ids("n4", "n1")).toEqual(["n0", "n4", "n5", "n6", "n1", "n2", "n3"]);
  });
  it("follows a layer through insertions, removals and its own edits", () => {
    const before = layersOf(source);
    const added = layersOf(source.replace("<Box>", "<Text>New</Text><Box>"));
    expect(followLayer(before, added, "n4")).toBe("n5");
    expect(followLayer(before, added, "n2")).toBe("n2");
    expect(followLayer(added, before, "n4")).toBe("");
    const edited = layersOf(source.replace("<Box>", "<Box padding={2}>"));
    expect(followLayer(before, edited, "n4")).toBe("n4");
  });
  it("finds an added layer", () => {
    const before = layersOf(source);
    const after = layersOf(source.replace("<Box>", "<Text>New</Text><Box>"));
    expect(newLayer(before, after)).toBe("n4");
    const twins = [{ to: "n0" }, { to: "n2" }];
    expect(newLayer(before, after, twins)).toBe("n1");
  });
});
