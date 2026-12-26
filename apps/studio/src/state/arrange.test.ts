import { describe, expect, it } from "vitest";
import type { NodeCommand } from "../../../../tooling/catalog";
import { applyBatch } from "../source/commands";
import { inspect } from "../source/tsx";
import {
  areSiblings,
  copyCommands,
  moveCommands,
  runOf,
  shiftCommands,
  wrapCommands,
} from "./arrange";
import { outermost } from "./tree";

const row = (body: string) =>
  `import { Box, Stack, Text } from "@lesomnus/nox";\nexport default () => <Stack>${body}</Stack>;\n`;
const t = (...names: string[]) =>
  names.map((n) => `<Text>${n}</Text>`).join("");
// n1 to n4 are a to d, n5 is the Box and n6 is e.
const source = row(`${t("a", "b", "c", "d")}<Box>${t("e")}</Box>`);
const { layers } = inspect(source).model;
const after = (commands: NodeCommand[]) => applyBatch(source, commands).source;

describe("arranging several layers", () => {
  it("moves them together, wherever they come from", () => {
    const to = (index?: number) => ({ parent: "n0", index });
    expect(after(moveCommands(layers, ["n2", "n1"], to(3)))).toBe(
      row(`${t("c", "a", "b", "d")}<Box>${t("e")}</Box>`),
    );
    expect(after(moveCommands(layers, ["n1", "n3", "n6"], to(2)))).toBe(
      row(`${t("b", "a", "c", "e", "d")}<Box></Box>`),
    );
    expect(after(moveCommands(layers, ["n3", "n4"], to(0)))).toBe(
      row(`${t("c", "d", "a", "b")}<Box>${t("e")}</Box>`),
    );
    expect(after(moveCommands(layers, ["n1", "n2"], to()))).toBe(
      row(`${t("c", "d")}<Box>${t("e")}</Box>${t("a", "b")}`),
    );
    for (const index of [1, 2, 3])
      expect(moveCommands(layers, ["n2", "n3"], to(index))).toEqual([]);
  });
  it("finds neighbours, whatever is between them", () => {
    const { layers } = inspect(
      row(`${t("a")}{/* b */}{x && ${t("c")}}{x}${t("d")}<Box>${t("e")}</Box>`),
    ).model;
    expect(runOf(layers, ["n1"])).toEqual(["n1", "n1"]);
    expect(runOf(layers, ["n3", "n1", "n2"])).toEqual(["n1", "n3"]);
    expect(runOf(layers, ["n1", "n3"])).toBeUndefined();
    expect(runOf(layers, ["n3", "n5"])).toBeUndefined();
    // What is in a selected one belongs to it.
    expect(runOf(layers, ["n3", "n4", "n5"])).toEqual(["n3", "n4"]);
    expect(runOf(layers, [])).toBeUndefined();
  });
  it("copies them to a place and keeps the originals", () => {
    const copy = (ids: string[], parent: string, index?: number) =>
      after(copyCommands(layers, ids, { parent, index }));
    expect(copy(["n1", "n2"], "n0", 2)).toBe(
      row(`${t("a", "b", "a", "b", "c", "d")}<Box>${t("e")}</Box>`),
    );
    expect(copy(["n1", "n3"], "n0", 1)).toBe(
      row(`${t("a", "a", "c", "b", "c", "d")}<Box>${t("e")}</Box>`),
    );
    expect(copy(["n3", "n4"], "n0", 0)).toBe(
      row(`${t("c", "d", "a", "b", "c", "d")}<Box>${t("e")}</Box>`),
    );
    expect(copy(["n1", "n6"], "n5")).toBe(
      row(`${t("a", "b", "c", "d")}<Box>${t("e", "a", "e")}</Box>`),
    );
  });
  it("gathers scattered siblings in one container", () => {
    expect(after(wrapCommands(layers, ["n4", "n1", "n3"], "Box")!)).toBe(
      `import { Box, Stack, Text } from "@lesomnus/nox";
export default () => (
  <Stack>
    <Box padding="md">
      <Text>a</Text>
      <Text>c</Text>
      <Text>d</Text>
    </Box>
    <Text>b</Text>
    <Box>
      <Text>e</Text>
    </Box>
  </Stack>
);
`,
    );
    expect(wrapCommands(layers, ["n1", "n6"], "Box")).toBeUndefined();
  });
  it("shifts them one place", () => {
    expect(after(shiftCommands(layers, ["n2", "n3"], 1))).toBe(
      row(`${t("a", "d", "b", "c")}<Box>${t("e")}</Box>`),
    );
    expect(after(shiftCommands(layers, ["n2", "n3"], -1))).toBe(
      row(`${t("b", "c", "a", "d")}<Box>${t("e")}</Box>`),
    );
    expect(shiftCommands(layers, ["n1"], -1)).toEqual([]);
    expect(shiftCommands(layers, ["n5"], 1)).toEqual([]);
  });
  it("leaves out what is inside another layer", () => {
    expect(outermost(layers, ["n6", "n5", "n1"])).toEqual(["n1", "n5"]);
    expect(areSiblings(layers, ["n6", "n5", "n1"])).toBe(true);
    expect(areSiblings(layers, ["n6", "n1"])).toBe(false);
  });
});
