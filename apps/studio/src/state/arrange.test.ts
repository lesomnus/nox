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
  stepCommands,
  textPlaces,
  withSpaces,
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

describe("elements among the words of a paragraph", () => {
  /** Every row of up to three elements with a text or none around each, such as `xaybz`. */
  const rows = [1, 2, 3].flatMap((count) =>
    Array.from({ length: 2 ** (count + 1) - 1 }, (_, i) => {
      const says = (at: number) => ((i + 1) >> at) & 1;
      const texts = [..."wxyz"].map((c, at) => (says(at) ? c : ""));
      return texts
        .slice(0, count + 1)
        .map((text, at) => (at ? "abc"[at - 1] : "") + text)
        .join("");
    }),
  );
  const isTag = (c: string) => "abc".includes(c);
  const pieces = (row: string, space: string) => {
    const parts = [...row].map((c) => (isTag(c) ? `<b>${c}</b>` : c));
    return `export default () => <main><p>${parts.join(space)}</p></main>;\n`;
  };
  const read = (source: string) =>
    source.replace(/^.*<p>|<\/p>.*$/gs, "").replace(/<\/?b>|\{" "\}|\s/g, "");
  for (const [name, space] of [
    ["side by side", ""],
    ["with a space between them", " "],
    ["with a space in braces between them", '{" "}'],
  ])
    it(`go past one at a time, ${name}`, () => {
      expect(rows).toHaveLength(25);
      for (const row of rows) {
        const source = pieces(row, space);
        const { layers } = inspect(source).model;
        const own = layers.filter((l) => l.name === "b");
        const parent = layers.find((l) => l.name === "p")!;
        const texts = [...row].filter((c) => !isTag(c));
        expect(textPlaces(layers, parent), row).toHaveLength(texts.length);
        for (const layer of own)
          for (const by of [-9, -1, 1, 9]) {
            const from = [...row].filter(isTag).join("")[own.indexOf(layer)];
            const at = row.indexOf(from);
            const to = Math.min(row.length - 1, Math.max(0, at + by));
            const next = [...row];
            next.splice(to, 0, ...next.splice(at, 1));
            const commands = stepCommands(layers, layer, by);
            expect(
              read(applyBatch(source, commands).source),
              `${from} of ${source} by ${by}`,
            ).toBe(next.join(""));
          }
      }
    }, 60_000);
});

describe("a link that comes into a text", () => {
  const page = (one: string, two: string) =>
    `export default () => (\n  <main>\n    <p>${one}</p>\n    <p>${two}</p>\n  </main>\n);\n`;
  const link = '<a href="#x">link</a>';
  for (const [text, index, next] of [
    ["One", undefined, `One ${link}`],
    ["One", 0, `${link} One`],
    ["One ", undefined, `One ${link}`],
    ["One (", undefined, `One (${link}`],
    [", and more", 0, `${link}, and more`],
    ["One <b>two</b> three", 0, `${link} One <b>two</b> three`],
    ["One <b>two</b> three", undefined, `One <b>two</b> three ${link}`],
    ["One <b>two</b>three", 2, `One <b>two</b>${link} three`],
  ] as const)
    it(`stands apart from its words: ${text} at ${index}`, () => {
      const source = page(link, text);
      const { layers } = inspect(source).model;
      const [, to] = layers.filter((l) => l.name === "p");
      const { id } = layers.find((l) => l.name === "a")!;
      const commands = withSpaces(
        layers,
        moveCommands(layers, [id], { parent: to.id, index }),
      );
      const flat = (text: string) =>
        text
          .replaceAll('{" "}', " ")
          .replace(/\{"([^"]*)"\}/g, "$1")
          .replace(/\s+/g, " ")
          .replace(/(<p>) | (?=<\/p>)/g, "$1");
      expect(flat(applyBatch(source, commands).source)).toContain(
        `<p>${next}</p>`,
      );
    });
});
