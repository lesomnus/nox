import { expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { layerChanges } from "./compare";
import { changedLayers, changesOf, sameChange, subjectOf } from "./marks";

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
  const keys = layerChanges(list("A", "B", "C", "D"), list("A")).map(subjectOf);
  expect(keys).toHaveLength(3);
  expect(new Set(keys).size).toBe(3);
});

it("finds a change again after the draft went on", () => {
  const layers = (body: string) => inspect(screen(body), "a.tsx").model.layers;
  const saved = layers(card);
  const texts = "<Text>A</Text><Text>B</Text>";
  const button = "<Button>Go</Button>";
  const draft = (inside: string, gap = 16) =>
    changesOf(saved, layers(`<Stack gap={${gap}}>${inside}</Stack>`));
  const told = (found: ReturnType<typeof sameChange>) =>
    found && `${found.kind} ${found.node}`;

  const first = draft(`<Text>A</Text>${button}`);
  expect(first.map(told)).toEqual(["changed n0", "added n2", "removed n0"]);
  // The text is back, and what is behind it has another ID.
  const next = draft(`${texts}${button}`);
  expect(first.map((c) => told(sameChange(c, next)))).toEqual([
    "changed n0",
    "added n3",
    undefined,
  ]);
  // Another one that takes the ID of the first is not the same.
  const other = draft(`<Text>A</Text><Text>New</Text><Text>B</Text>${button}`);
  expect(told(sameChange(first[1], other))).toBe("added n4");
  const over = draft(texts, 8);
  expect(first.map((c) => sameChange(c, over))).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
});

it("does not take one change of a layer for the other one", () => {
  const layers = (body: string) => inspect(screen(body), "a.tsx").model.layers;
  const saved = layers(
    `<Stack><Text>Some words</Text><Button>Go</Button><Text>End</Text></Stack>`,
  );
  const text = (tag: string) => `<Text${tag}>Some words</Text>`;
  const draft = (inside: string) =>
    changesOf(saved, layers(`<Stack>${inside}</Stack>`));
  const rest = `<Button>Go</Button><Text>End</Text>`;
  const both = draft(`${rest}${text(' size="sm"')}`);
  expect(both.map((c) => c.kind)).toEqual(["changed", "moved"]);
  // The next state still has both, then only one of them.
  const again = draft(`${rest}${text(' size="lg"')}`);
  expect(both.map((c) => sameChange(c, again)?.kind)).toEqual([
    "changed",
    "moved",
  ]);
  const moved = draft(`${rest}${text("")}`);
  expect(both.map((c) => sameChange(c, moved)?.kind)).toEqual([
    undefined,
    "moved",
  ]);
});
