import { expect, it } from "vitest";
import { givenIn, placeholdersOf } from "./given";

const source = `import type { ReactNode } from "react";
type Props = { title: string; action?: ReactNode; foot?: ReactNode; children?: ReactNode };
export function Card({ title, action, children, foot = null }: Props) {
  const all = wrap({ children });
  return (
    <Stack lead={action}>
      <Text>{title}</Text>
      Hello {action}
      {children}
      {foot}
    </Stack>
  );
}
const Other = (props: { children?: ReactNode }) => <p>{props.children}</p>;
`;
const from = (text: string) => ({
  start: source.indexOf(text),
  end: source.length,
});

it("finds where a component shows what its uses give", () => {
  const { start } = from("Card");
  const found = givenIn(source, { start, end: source.indexOf("const Other") });
  expect(
    found.map(({ name, start }) => [name, source.slice(start, start + 7)]),
  ).toEqual([
    ["action", "{action"],
    ["children", "{childr"],
    ["foot", "{foot}\n"],
  ]);
  // One with a default shows that.
  expect(placeholdersOf(found)).toEqual({
    action: { $nox: "slot", name: "action" },
    children: { $nox: "slot", name: "children" },
  });
  expect(givenIn(source, from("Other")).map((g) => g.name)).toEqual([
    "children",
  ]);
});
