import { expect, it } from "vitest";
import { layerChanges } from "../state/compare";
import { inspect } from "../source/tsx";
import { codeOf } from "./change-card";
import {
  classWords,
  canTakeBack,
  importsOf,
  leftOver,
  oldClasses,
  oldProperties,
  whatItTakes,
  withOldTag,
} from "./take-back";

const screen = (
  body: string,
) => `import { Box, Grid, Stack, Text } from "@lesomnus/nox";
export default () => (
  ${body}
);`;
/** The only change between two versions, with their sources. */
function only(before: string, after: string) {
  const [old, now] = [screen(before), screen(after)];
  const layers = (source: string) => inspect(source, "a.tsx").model.layers;
  const changes = layerChanges(layers(old), layers(now));
  expect(changes).toHaveLength(1);
  return [changes[0], old, now] as const;
}

it("gives a container its old tag and keeps what changed inside of it", () => {
  const found = only(
    "<Stack gap={8}><Text>A</Text></Stack>",
    "<Stack gap={16} wrap><Text>A</Text></Stack>",
  );
  expect(codeOf(...found)).toEqual({
    before: "<Stack gap={8}>",
    after: "<Stack gap={16} wrap>",
  });
  expect(withOldTag(...found)).toBe("<Stack gap={8}><Text>A</Text></Stack>");
});

it("gives the same things their old container", () => {
  const found = only(
    "<Stack gap={8}><Text>A</Text><Text>B</Text></Stack>",
    "<Grid columns={2}><Text>A</Text><Text>B</Text></Grid>",
  );
  expect(found[0].kind).toBe("changed");
  expect(withOldTag(...found)).toBe(
    "<Stack gap={8}><Text>A</Text><Text>B</Text></Stack>",
  );
});

it("takes back one new layer only if nothing older is inside", () => {
  const [wrapped] = only(
    "<Stack><Text>A</Text></Stack>",
    "<Stack><Box padding={8}><Text>A</Text></Box></Stack>",
  );
  expect([wrapped.kind, canTakeBack(wrapped)]).toEqual(["wrapped", true]);
  const [gone] = only(
    "<Stack><Box padding={8}><Text>A</Text></Box></Stack>",
    "<Stack><Text>A</Text></Stack>",
  );
  expect([gone.kind, canTakeBack(gone)]).toEqual(["removed", false]);
});

it("takes the text back together with the tag", () => {
  const found = only(
    "<Stack><Text>Old</Text></Stack>",
    "<Stack><Text lines={1}>New</Text></Stack>",
  );
  expect(codeOf(...found)).toEqual({
    before: "<Text>Old</Text>",
    after: "<Text lines={1}>New</Text>",
  });
  expect(withOldTag(...found)).toBe("<Text>Old</Text>");
});

it("can do it with properties, for an agent that may not write JSX", () => {
  const [change] = only(
    "<Stack gap={8} padding={4}><Text>A</Text></Stack>",
    "<Stack gap={16} radius={2}><Text>A</Text></Stack>",
  );
  const commands = oldProperties(change)!;
  expect(commands).toHaveLength(3);
  expect(commands).toEqual(
    expect.arrayContaining([
      { type: "set", id: "n0", name: "gap", value: 8 },
      { type: "set", id: "n0", name: "padding", value: 4 },
      { type: "unset", id: "n0", name: "radius" },
    ]),
  );
});

it("names the classes that came and went", () => {
  const words = (before: string, after: string) =>
    classWords(only(`<h1${before}>A</h1>`, `<h1${after}>A</h1>`)[0]);
  expect(words(' className="a b"', ' className="a c d"')).toEqual([
    "Added classes c d",
    "Removed class b",
  ]);
  expect(words("", ' className="a"')).toEqual(["Added class a"]);
  expect(words(' className="a"', ' className="a" title="T"')).toEqual([]);
  expect(words(' className="a"', " className={clsx(x)}")).toEqual([]);
});

it("takes back single classes, whatever else the element has by then", () => {
  const found = (before: string, after: string) =>
    only(`<h1${before}>A</h1>`, `<h1${after}>A</h1>`)[0];
  const change = found(' className="a b"', ' className="a c d"');
  expect(oldClasses(change)).toEqual([
    { type: "class", id: "h0", add: ["b"], remove: ["c", "d"] },
  ]);
  expect(whatItTakes(change)).toBe(
    "Takes away classes c d and puts back class b: all that this draft changed on this element.",
  );
  expect(oldClasses(found("", ' className="a"'))).toEqual([
    { type: "class", id: "h0", remove: ["a"] },
  ]);
  // More than the classes changed.
  const more = found(' className="a"', ' className="b" title="T"');
  expect(oldClasses(more)).toBeUndefined();
  expect(oldProperties(more)).toEqual(
    expect.arrayContaining([
      { type: "class", id: "h0", add: ["a"], remove: ["b"] },
      { type: "unset", id: "h0", name: "title" },
    ]),
  );
  expect(oldClasses(found(' className="a"', " className={x}"))).toBeUndefined();
});

it("shows a removed element as if it began at the start of a line", () => {
  const found = only(
    "<Stack>\n    <Stack>\n      <Text>A</Text>\n    </Stack>\n  </Stack>",
    "<Stack>\n  </Stack>",
  );
  expect(codeOf(...found)).toEqual({
    before: "<Stack>\n  <Text>A</Text>\n</Stack>",
    after: "",
  });
});

it("says what goes away with a change", () => {
  const [tag] = only(
    "<Stack gap={8} padding={4}><Text>A</Text></Stack>",
    "<Stack gap={16} radius={2}><Text>A</Text></Stack>",
  );
  expect(whatItTakes(tag)).toBe(
    "Resets gap, padding and radius: all that this draft changed on this element.",
  );
  const [around] = only("<Text>A</Text>", "<Box><Text>A</Text></Box>");
  expect(whatItTakes(around)).toBe("Removes it. What is inside stays.");
  const [text] = only("<Text>Old</Text>", "<Text>New</Text>");
  expect(whatItTakes(text, 2)).toBe(
    "Resets the text to “Old”: all that this draft changed on this element, also from earlier requests.",
  );
});

it("shows and names a text that became code", () => {
  const found = only("<Text>Studio team</Text>", "<Text>{teamName}</Text>");
  expect(codeOf(...found)).toEqual({
    before: "<Text>Studio team</Text>",
    after: "<Text>{teamName}</Text>",
  });
  expect(withOldTag(...found)).toBe("<Text>Studio team</Text>");
  expect(whatItTakes(found[0])).toMatch(/^Resets the text to “Studio team”:/);
});

it("tells about a layer that moved and changed", () => {
  const line = (text: string) => `<Text>${text}</Text>`;
  const text = (source: string) =>
    inspect(screen(source), "a.tsx").model.layers;
  const [a, b, c] = ["One two three", "Four", "Five"].map(line);
  const changes = layerChanges(
    text(`<Stack>${a}${b}${c}</Stack>`),
    text(
      `<Stack>${b}${c}${a.replace("<Text>", '<Text variant="title">')}</Stack>`,
    ),
  );
  expect(changes.map((c) => c.kind).sort()).toEqual(["changed", "moved"]);
  const of = (kind: string) => changes.find((c) => c.kind === kind)!;
  expect(whatItTakes(of("moved"), 1, changes)).toBe(
    "Moves it back. What changed in it stays: variant.",
  );
  expect(whatItTakes(of("changed"), 1, changes)).toMatch(
    /^Resets variant: .*It stays where it is now\.$/,
  );
});

it("changes an element back to the one that it was", () => {
  const found = only(
    "<Stack gap={8}><Text>A</Text><Text>B</Text></Stack>",
    "<Box><Text>A</Text><Text>B</Text></Box>",
  );
  expect(whatItTakes(found[0])).toMatch(
    /^Changes it back to Stack and resets gap:/,
  );
  expect(oldProperties(found[0])).toBeUndefined();
  const [heading, old, now] = only("<h3>Orders</h3>", "<h4>Orders</h4>");
  expect(heading.kind).toBe("changed");
  expect(whatItTakes(heading)).toMatch(/^Changes it back to h3:/);
  expect(withOldTag(heading, old, now)).toBe("<h3>Orders</h3>");
});

it("finds the imports that only the draft needed", () => {
  const file = (names: string, body: string) =>
    `import { ${names} } from "@lesomnus/nox";\nexport default () => ${body};`;
  const old = file("Stack", "<Stack />");
  const now = file("Stack, Box, Text as T", "<Box><T>Boxes</T></Box>");
  expect(
    leftOver(old, now, file("Stack, Box, Text as T", "<Stack />")),
  ).toEqual([
    { type: "remove_import", module: "@lesomnus/nox", name: "Box" },
    {
      type: "remove_import",
      module: "@lesomnus/nox",
      name: "Text",
      alias: "T",
    },
  ]);
  expect(leftOver(old, now, now)).toEqual([]);
  // The file had one that nothing uses.
  expect(leftOver(now, now, old)).toEqual([]);
});

it("reads the names of imports", () => {
  const found = importsOf(
    `import React, { useState as use, type FC } from "react";\nimport {\n  Stack,\n} from "@lesomnus/nox";`,
  );
  expect([...found]).toEqual([
    ["use", { module: "react", name: "useState" }],
    ["Stack", { module: "@lesomnus/nox", name: "Stack" }],
  ]);
});
