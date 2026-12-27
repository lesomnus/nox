import { expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { layerChanges } from "./compare";
import { changedLayers, keyOf } from "./marks";

const screen = (body: string) =>
  `import { Button, Stack, Text } from "@lesomnus/nox";
export default () => (${body});`;
const marks = (before: string, after: string) => {
  const now = inspect(screen(after), "a.tsx").model.layers;
  const found = changedLayers(
    inspect(screen(before), "a.tsx").model.layers,
    now,
  );
  return now
    .filter((l) => found.has(l.id))
    .map((l) => `${found.get(l.id)} ${l.opening}`);
};
const card = "<Stack gap={8}><Text>A</Text><Text>B</Text></Stack>";

it("marks what differs and nothing around it", () => {
  expect(marks(card, card)).toEqual([]);
  expect(marks(card, card.replace("8", "16"))).toEqual([
    "changed <Stack gap={16}>",
  ]);
  expect(marks(card, card.replace("B", "C"))).toEqual(["changed <Text>"]);
  expect(
    marks(
      card,
      card.replace("<Text>B", "<Button><Text>x</Text></Button><Text>B"),
    ),
  ).toEqual(["added <Button>"]);
  expect(marks(card, card.replace("<Text>A</Text>", ""))).toEqual([]);
  expect(marks(card, `<Stack direction="row">${card}</Stack>`)).toEqual([
    'wrapped <Stack direction="row">',
  ]);
});

it("tells where something was removed, and what only moved", () => {
  const changes = (before: string, after: string) =>
    layerChanges(
      inspect(screen(before), "a.tsx").model.layers,
      inspect(screen(after), "a.tsx").model.layers,
    ).map(({ kind, node, index, before }) => [
      kind,
      node,
      index,
      before?.opening,
    ]);
  expect(changes(card, card.replace("<Text>B</Text>", ""))).toEqual([
    ["removed", "n0", 1, "<Text>"],
  ]);
  const button = "<Button>Go</Button>";
  expect(
    changes(
      `<Stack>${button}<Text>A</Text></Stack>`,
      `<Stack><Text>A</Text>${button}</Stack>`,
    ),
  ).toEqual([["moved", "n2", undefined, "<Button>"]]);
});

it("tells where a moved layer was", () => {
  const layers = (body: string) => inspect(screen(body), "a.tsx").model.layers;
  const homes = (before: string, after: string) =>
    layerChanges(layers(before), layers(after)).map(({ kind, home }) => [
      kind,
      home,
    ]);
  const [a, b, c] = ["A", "B", "C"].map((t) => `<Text>${t}</Text>`);
  const button = "<Button>Go</Button>";
  expect(
    homes(
      `<Stack>${a}${button}${b}${c}</Stack>`,
      `<Stack>${a}${b}${c}${button}</Stack>`,
    ),
  ).toEqual([["moved", { node: "n0", index: 1 }]]);
  // Into another container.
  expect(
    homes(
      `<Stack>${a}${button}<Stack>${b}</Stack></Stack>`,
      `<Stack>${a}<Stack>${b}${button}</Stack></Stack>`,
    ),
  ).toEqual([["moved", { node: "n0", index: 1 }]]);
});

it("tells several apart that are gone from the same place", () => {
  const list = (...names: string[]) =>
    inspect(
      screen(
        `<Stack>${names.map((n) => `<Text>${n}</Text>`).join("")}</Stack>`,
      ),
      "a.tsx",
    ).model.layers;
  const keys = layerChanges(list("A", "B", "C", "D"), list("A")).map(keyOf);
  expect(keys).toHaveLength(3);
  expect(new Set(keys).size).toBe(3);
});
