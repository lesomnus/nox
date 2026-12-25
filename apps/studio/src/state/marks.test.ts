import { expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { changedLayers } from "./marks";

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
    'changed <Stack direction="row">',
    "added <Stack gap={8}>",
  ]);
});
