import { describe, expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { attributeLine, locateLayers } from "./source";
import { followLayer, stageMove } from "./tree";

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

describe("source ranges", () => {
  it("pairs nested and self-closing elements of the same name", () => {
    const layers = layersOf(source);
    const ranges = locateLayers(source, layers);
    const text = layers.map((l) => {
      const { start, end } = ranges.get(l.id)!;
      return source.slice(start, end);
    });
    expect(text[0]).toMatch(/^<Stack\n[\s\S]*<\/Box>\n {2}<\/Stack>$/);
    expect(text.slice(1)).toEqual([
      "<Stack />",
      "<Stack><Text>A</Text></Stack>",
      "<Text>A</Text>",
      "<Box><Stack><Stack>B</Stack></Stack></Box>",
      "<Stack><Stack>B</Stack></Stack>",
      "<Stack>B</Stack>",
    ]);
    expect(attributeLine(layers[0], "gap")).toBe(4);
  });
  it("gives no ranges while the text and layers differ", () => {
    expect(locateLayers("", layersOf(source)).size).toBe(0);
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
});
