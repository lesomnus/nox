import { expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { layerChanges } from "./compare";

const layers = (body: string) =>
  inspect(
    `import { Box, Button, Divider, Grid, Stack, Text } from "@lesomnus/nox";
export default () => (${body});`,
    "a.tsx",
  ).model.layers;
/** Each change with the tag it is about, and the text inside of it. */
const changes = (before: string, after: string) =>
  layerChanges(layers(before), layers(after)).map((c) => {
    const { opening, fields } = (c.after ?? c.before)!;
    const text = fields.find((f) => f.name === "content")?.value;
    return `${c.kind} ${opening.replace(/\s+/g, " ")}${text ?? ""}`;
  });
const stack = (...parts: string[]) => `<Stack>${parts.join("")}</Stack>`;

const section = (name: string, count: number, box = "<Box padding={8}>") =>
  `<Stack gap={8}><Text as="h2">${name}</Text><Stack direction="row">
    ${box}<Text>Open</Text><Text>${count}</Text></Box>
    ${box}<Text>Done</Text><Text>${count * 3}</Text></Box>
  </Stack><Button>See all</Button></Stack>`;
const [orders, stock, refunds, people] = [
  section("Orders", 12),
  section("Stock", 26),
  section("Refunds", 33),
  section("People", 19),
];

it("marks a section that moved, and none that others moved around", () => {
  expect(
    changes(
      stack(orders, stock, people, refunds),
      stack(orders, refunds, stock, people),
    ),
  ).toEqual(["moved <Stack gap={8}>"]);
  // One of the dividers has to come along.
  const line = "<Divider />";
  expect(
    changes(
      stack(orders, line, stock, line, refunds),
      stack(refunds, line, orders, line, stock),
    ),
  ).toEqual(["moved <Stack gap={8}>", "moved <Divider />"]);
});

it("marks what else is different in a section that moved", () => {
  expect(
    changes(
      stack(orders, stock, people, refunds),
      stack(
        orders,
        section("Refunds", 33, "<Box padding={8} border>"),
        stock,
        people,
      ),
    ),
  ).toEqual([
    "moved <Stack gap={8}>",
    "changed <Box padding={8} border>",
    "changed <Box padding={8} border>",
  ]);
});

/** The same list with one more. */
const plus = (list: string[], at: number, one: string) => [
  ...list.slice(0, at),
  one,
  ...list.slice(at),
];
const row = (name: string, role: string) =>
  `<Stack direction="row"><Text>${name}</Text><Text>${role}</Text><Button>Edit</Button></Stack>`;
const rows = [row("Lin", "Design"), row("Ada", "Code"), row("Sam", "Text")];

it("marks one row that was pasted among others", () => {
  for (const at of [0, 1, 2, 3])
    for (const pasted of [row("Kim", "Code"), rows[1]])
      expect(changes(stack(...rows), stack(...plus(rows, at, pasted)))).toEqual(
        ['added <Stack direction="row">'],
      );
});

it("marks one row that was pasted before one that is different", () => {
  expect(
    changes(
      stack(...rows),
      stack(rows[0], row("Kim", "Sales"), row("Ada", "Lead"), rows[2]),
    ),
  ).toEqual(['added <Stack direction="row">', "changed <Text>Lead"]);
});

it("marks the container that is put around a layer", () => {
  const button = "<Button>Edit</Button>";
  const old = stack("<Text>A</Text>", button, ...rows);
  const box = (inside: string) => `<Box padding={4}>${inside}</Box>`;
  expect(changes(old, stack("<Text>A</Text>", box(button), ...rows))).toEqual([
    "wrapped <Box padding={4}>",
  ]);
  // The layer can be different too.
  const solid = '<Button variant="solid">Edit</Button>';
  expect(changes(old, stack("<Text>A</Text>", box(solid), ...rows))).toEqual([
    "wrapped <Box padding={4}>",
    'changed <Button variant="solid">Edit',
  ]);
  expect(changes(old, box(old))).toEqual(["wrapped <Box padding={4}>"]);
  // And back.
  expect(changes(stack("<Text>A</Text>", box(button), ...rows), old)).toEqual([
    "removed <Box padding={4}>",
  ]);
});

it("marks another container around the same layers", () => {
  expect(
    changes(
      stack(orders, `<Stack gap={4}>${rows.join("")}</Stack>`),
      stack(orders, `<Grid columns={3}>${rows.join("")}</Grid>`),
    ),
  ).toEqual(["changed <Grid columns={3}>"]);
});

it("marks a text that is code now, or other code", () => {
  const show = (text: string) => stack(`<Text>${text}</Text>`, "<Divider />");
  expect(changes(show("Studio team"), show("{teamName}"))).toEqual([
    "changed <Text>",
  ]);
  expect(changes(show("{first}"), show("{second}"))).toEqual([
    "changed <Text>",
  ]);
  // What a container shows besides its layers is not the code of those layers.
  expect(changes(stack("{note}"), stack("{note}", "<Text>New</Text>"))).toEqual(
    ["added <Text>New"],
  );
});

it("marks the same text in another element once", () => {
  const part = (tag: string, text: string) => `<${tag}>${text}</${tag}>`;
  expect(
    changes(
      stack(part("h3", "Orders"), "<Text>12</Text>"),
      stack(part("h4", "Orders"), "<Text>12</Text>"),
    ),
  ).toEqual(["changed <h4>Orders"]);
  expect(
    changes(
      `<Stack gap={8}>${rows.join("")}</Stack>`,
      `<Box padding={8}>${rows.join("")}</Box>`,
    ),
  ).toEqual(["changed <Box padding={8}>"]);
  // Another one with another text is another one.
  expect(
    changes(stack(part("h3", "Orders")), stack(part("h4", "Stock"))),
  ).toEqual(["added <h4>Stock", "removed <h3>Orders"]);
});

it("does not mark a tag that only has other line breaks", () => {
  expect(
    changes(
      `<Grid columns={3} below={[{ width: 480, columns: 1 }]}><Text>A</Text></Grid>`,
      `<Grid
        columns={3}
        below={[
          { width: 480, columns: 1 },
        ]}
      ><Text>A</Text></Grid>`,
    ),
  ).toEqual([]);
  expect(changes('<Box title="a b" />', '<Box title="a  b" />')).toHaveLength(
    1,
  );
});

it("is quick with a large screen", () => {
  const many = (at: number, extra: string) =>
    stack(
      ...plus(
        Array.from({ length: 400 }, (_, i) => section(`Part ${i}`, i + at)),
        7,
        extra,
      ),
    );
  const [before, after] = [layers(many(0, "")), layers(many(1, row("A", "B")))];
  // It takes a fifth of a second. The best of some rounds and a wide limit leave room for other work
  // on the machine, and comparing each layer with each other one would still take far longer.
  const times = [1, 2, 3].map(() => {
    const start = performance.now();
    layerChanges(before, after);
    return performance.now() - start;
  });
  expect(Math.min(...times)).toBeLessThan(5000);
  // Most of it goes into reading the two screens.
}, 60_000);

it("puts a layer back behind the text that it stood after", () => {
  const layers = (body: string) =>
    inspect(`export default () => (<div>${body}</div>);`, "a.tsx").model.layers;
  const placeOf = (before: string, after: string) => {
    const found = layerChanges(layers(before), layers(after)).find(
      (c) => c.kind === "moved" || c.kind === "removed",
    )!;
    return found.home?.index ?? found.index;
  };
  const aside = "<hr /><section><i>Aside</i></section>";
  // Into another container.
  expect(
    placeOf(
      `<p>Hello <b>you</b></p>${aside}`,
      "<p>Hello </p><hr /><section><i>Aside</i><b>you</b></section>",
    ),
  ).toBe(1);
  expect(
    placeOf(
      `<p><u>A</u> and <b>you</b> too <s>B</s></p>${aside}`,
      "<p><u>A</u> and <s>B</s></p><hr /><section><i>Aside</i><b>you</b></section>",
    ),
  ).toBe(2);
  // In the same one, where it takes a place itself.
  const card = "<section><i>A</i></section>";
  expect(placeOf(`Hello <b>you</b>${card}`, `Hello ${card}<b>you</b>`)).toBe(1);
  expect(placeOf(`${card}Hello <b>you</b>`, `<b>you</b>${card}Hello`)).toBe(3);
  // The text went as well.
  expect(
    placeOf(
      `<p>Hello <b>you</b></p>${aside}`,
      "<p></p><hr /><section><i>Aside</i><b>you</b></section>",
    ),
  ).toBe(0);
  expect(placeOf("Hello <b>you</b>", "Hello")).toBe(1);
  expect(placeOf("<b>you</b> Hello", "Hello")).toBe(0);
});

it("marks a layer that went past a text of its container", () => {
  const cell = (inside: string) => stack(`<Box>${inside}</Box>`);
  const avatar = '<Button name="ada" />';
  const [first, last] = [cell(`${avatar}Ada`), cell(`Ada${avatar}`)];
  const moved = (before: string, after: string) =>
    layerChanges(layers(before), layers(after)).map((c) => [c.kind, c.home]);
  expect(changes(last, first)).toEqual(['moved <Button name="ada" />']);
  // Where it goes back to, among the children there are now.
  expect(moved(last, first)).toEqual([["moved", { node: "n1", index: 2 }]]);
  expect(moved(first, last)).toEqual([["moved", { node: "n1", index: 0 }]]);
  const slot = `{open && ${avatar}}`;
  expect(changes(cell(`Ada${slot}`), cell(`${slot}Ada`))).toEqual([
    'moved <Button name="ada" />',
  ]);
  // The space and the words around it are not its place.
  expect(changes(cell(`Ada{" "}${avatar}`), last)).not.toContain(
    'moved <Button name="ada" />',
  );
  expect(changes(cell(`Bob${avatar}`), last)).toEqual(["changed <Box>"]);
});
