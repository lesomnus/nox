import { describe, expect, it } from "vitest";
import type { Layer } from "../../../../tooling/catalog";
import { inspect } from "../source/tsx";
import { nameOfAlign, planAlign, type Alignment, type Shown } from "./align";
import { readModel } from "./html";

const read = (body: string): Layer[] => {
  const source = `import { Box, Button, Dialog, Grid, Layer, LayerItem, Stack, Text } from "@lesomnus/nox";\nconst wide = "center" as const;\nexport default () => (\n  ${body}\n);\n`;
  const { wire } = inspect(source, "screen.tsx");
  return readModel(wire, source).layers;
};
/** The layers are chosen by their places in the source. */
const plan = (body: string, chosen: number[], how: string, shown?: Shown) => {
  const layers = read(body);
  const at = (id: string) => layers.findIndex((l) => l.id === id);
  const [axis, to] = how.split(" ") as [Alignment["axis"], Alignment["to"]];
  const result = planAlign(
    layers,
    chosen.map((i) => layers[i].id),
    { axis, to },
    () => shown,
  );
  return "reason" in result
    ? result.reason
    : {
        set: result.set.map(([id, values]) => [at(id), values]),
        ...(result.note && { note: result.note }),
      };
};
const column = "<Stack><Text>a</Text><Text>b</Text><Button>c</Button></Stack>";
const row = column.replace("<Stack>", '<Stack direction="row">');

describe("a Stack", () => {
  it("aligns all of its children by itself", () => {
    expect(plan(column, [1, 2, 3], "x center")).toEqual({
      set: [[0, { align: "center" }]],
    });
    expect(plan(column, [1, 2, 3], "y end")).toEqual({
      set: [[0, { justify: "end" }]],
    });
    expect(plan(row, [1, 2, 3], "x end")).toEqual({
      set: [[0, { justify: "end" }]],
    });
    expect(plan(row, [1, 2, 3], "y start")).toEqual({
      set: [[0, { align: "start" }]],
    });
  });
  it("lets some of them say it across", () => {
    expect(plan(column, [2], "x end")).toEqual({
      set: [[2, { alignSelf: "end" }]],
    });
    expect(plan(column, [1, 3], "x end")).toEqual({
      set: [[1, { alignSelf: "end" }]],
      note: "Button has no align self.",
    });
    expect(plan(column, [3], "x end")).toBe(
      "Button has no align self. Select all 3 layers in Stack to align them together.",
    );
  });
  it("says that it lays them out along its direction", () => {
    expect(plan(row, [1], "x end")).toBe(
      "Stack lays these out in a row; use Justify of Stack, or select all 3 of them.",
    );
  });
  it("takes back what one of them says against it", () => {
    expect(
      plan(
        '<Stack><Text alignSelf="end">a</Text><Text>b</Text></Stack>',
        [1, 2],
        "x center",
      ),
    ).toEqual({
      set: [
        [0, { align: "center" }],
        [1, { alignSelf: undefined }],
      ],
    });
  });
  it("tells that nothing moves without room", () => {
    const shown = { display: "flex", direction: "column", room: 0 };
    expect(plan(column, [1, 2, 3], "y end", shown)).toMatchObject({
      note: "Stack is only as high as what is in it, so nothing moves until it is larger.",
    });
  });
  it("follows the canvas, where a rule can turn it", () => {
    const shown = { display: "flex", direction: "column", room: 9 };
    expect(plan(row, [1, 2, 3], "x end", shown)).toEqual({
      set: [[0, { align: "end" }]],
    });
  });
  it("distributes all along its direction", () => {
    expect(plan(row, [1, 2, 3], "x between")).toEqual({
      set: [[0, { justify: "space-between" }]],
    });
    expect(plan(row, [1, 2], "x between")).toContain("Select all 3");
    expect(plan(row, [1, 2, 3], "y between")).toContain(
      "nothing to distribute up and down",
    );
    expect(plan("<Stack><Text>a</Text></Stack>", [1], "y between")).toBe(
      "Distributing needs two or more layers.",
    );
  });
  it("leaves alone what code decides", () => {
    expect(
      plan("<Stack align={wide}><Text>a</Text></Stack>", [1], "x end"),
    ).toBe("Code decides align of Stack in line 4.");
  });
});

it("a Grid aligns on both axes", () => {
  const grid = "<Grid><Text>a</Text><Text>b</Text></Grid>";
  expect(plan(grid, [1, 2], "x end")).toEqual({
    set: [[0, { justify: "end" }]],
  });
  expect(plan(grid, [1], "x end")).toEqual({
    set: [[1, { justifySelf: "end" }]],
  });
  expect(plan(grid, [1], "y center")).toEqual({
    set: [[1, { alignSelf: "center" }]],
  });
  expect(plan(grid, [1, 2], "x between")).toContain("is a grid");
});

describe("elements of HTML", () => {
  const flex = (style: string) =>
    `<div style={{ display: "flex"${style} }}><p>a</p><p>b</p></div>`;
  it("say it in their style", () => {
    expect(plan(flex(""), [1, 2], "x end")).toEqual({
      set: [[0, { justifyContent: "end" }]],
    });
    expect(plan(flex(""), [1, 2], "y end")).toEqual({
      set: [[0, { alignItems: "end" }]],
    });
    expect(plan(flex(""), [1], "y end")).toEqual({
      set: [[1, { alignSelf: "end" }]],
    });
  });
  it("can run the other way", () => {
    expect(
      plan(flex(', flexDirection: "row-reverse"'), [1, 2], "x end"),
    ).toEqual({ set: [[0, { justifyContent: "start" }]] });
  });
  it("may get their layout from a style sheet", () => {
    const plain = "<div><p>a</p><p>b</p></div>";
    // Without a picture of it, nobody knows.
    expect(plan(plain, [1, 2], "x end")).toContain("does not show div");
    const shown = { display: "grid", direction: "row", room: 9 };
    expect(plan(plain, [1, 2], "x end", shown)).toEqual({
      set: [[0, { justifyItems: "end" }]],
    });
  });
});

describe("an element that puts its children one below another", () => {
  const page =
    "<main><p>a</p><section><p>b</p></section><a>c</a><i>d</i></main>";
  const block = { display: "block", fills: true };
  const shown = (over: Partial<Shown> = {}): Shown => ({
    ...{ display: "block", direction: "row", room: 0, textAlign: "start" },
    children: {
      h1: { ...block, words: true, textAlign: "start" },
      h2: block,
      ...{ h4: { display: "inline" }, h5: { display: "inline" } },
    },
    ...over,
  });
  const advice = "Select all 4 layers in main to align them together.";
  const inline = { h1: { display: "inline" }, h2: { display: "inline-block" } };
  const line = "<main><a>c</a><i>d</i></main>";
  it("centers one of them by itself", () => {
    expect(plan(page, [1], "x center", shown())).toEqual({
      set: [[1, { textAlign: "center" }]],
      note: "Text align of p is center now.",
    });
    const sized = page.replace("<p>a", "<p style={{ maxWidth: 200 }}>a");
    expect(plan(sized, [1], "x center", shown())).toEqual({
      set: [[1, { marginLeft: "auto", marginRight: "auto" }]],
      note: "Auto margins center p in main.",
    });
    expect(plan(sized, [1], "x end", shown())).toMatchObject({
      set: [[1, { marginLeft: "auto", marginRight: undefined }]],
    });
  });
  it("becomes a flex column for all of them", () => {
    expect(plan(page, [1, 2, 4, 5], "x center", shown())).toEqual({
      set: [
        [0, { display: "flex", flexDirection: "column", alignItems: "center" }],
      ],
      note: "main is a flex column now, with align items center. a and i shared a line and are in lines of their own.",
    });
    expect(plan(page, [1, 2, 4, 5], "y end", shown())).toMatchObject({
      set: [
        [
          0,
          { display: "flex", flexDirection: "column", justifyContent: "end" },
        ],
      ],
    });
  });
  it("aligns a line as text", () => {
    expect(plan(line, [1, 2], "x center", shown({ children: inline }))).toEqual(
      {
        set: [[0, { textAlign: "center" }]],
        note: "Text align of main is center now.",
      },
    );
    expect(
      plan(line, [1, 2], "x between", shown({ children: inline })),
    ).toMatchObject({
      set: [[0, { display: "flex", justifyContent: "space-between" }]],
    });
  });
  it("gives no advice that it refuses then", () => {
    // Every reason that names a step, and that step.
    expect(plan(page, [4], "x center", shown())).toBe(
      `a is on a line with others in main. ${advice}`,
    );
    expect(plan(page, [1], "y center", shown())).toContain(advice);
    expect(plan(page, [2], "x center", shown())).toContain("Give it a width");
    const sized = page.replace("<section", "<section style={{ width: 90 }}");
    expect(plan(sized, [2], "x center", shown())).toHaveProperty("set");
    expect(
      plan(line, [1, 2], "x center", shown({ children: inline, text: true })),
    ).toHaveProperty("set");
  });
  it("centers the page if it has a width", () => {
    expect(plan(page, [0], "x center")).toContain("Give it a width");
    const sized = page.replace("<main", "<main style={{ maxWidth: 720 }}");
    expect(plan(sized, [0], "x center")).toEqual({
      set: [[0, { marginLeft: "auto", marginRight: "auto" }]],
      note: "Auto margins center main in the page.",
    });
    // It has no margins, and what Shift+A puts around it aligns it.
    expect(plan("<Stack maxWidth={720} />", [0], "x center")).toContain(
      "select Stack in that",
    );
  });
  it("aligns a component without margins by what is around it", () => {
    const sole = "<main><Button>a</Button></main>";
    const children = { h1: { display: "block", fills: true } };
    expect(plan(sole, [1], "x center", shown({ children }))).toMatchObject({
      set: [
        [0, { display: "flex", flexDirection: "column", alignItems: "center" }],
      ],
    });
    // Selecting all would not help, so nothing advises it.
    const code = page.replace("<main", "<main style={wide}");
    expect(plan(code, [4], "x center", shown())).not.toContain("Select all");
  });
});

it("says why other containers cannot", () => {
  expect(plan(column, [0], "x end")).toContain("select Stack in that");
  expect(plan(column, [0], "y end")).toContain("outermost layer");
  expect(plan("<Box><Text>a</Text></Box>", [1], "x end")).toContain("Shift+A");
  expect(
    plan(
      "<Layer><LayerItem x={1}><Text>a</Text></LayerItem></Layer>",
      [1],
      "x end",
    ),
  ).toContain("Anchor");
  expect(
    plan(
      "<Stack><Stack><Text>a</Text></Stack><Text>b</Text></Stack>",
      [2, 3],
      "x end",
    ),
  ).toBe("Select layers of one container to align them.");
});

it("has the names of Figma", () => {
  expect(nameOfAlign({ axis: "x", to: "start" })).toBe("Align left");
  expect(nameOfAlign({ axis: "y", to: "end" })).toBe("Align bottom");
  expect(nameOfAlign({ axis: "y", to: "center" })).toBe(
    "Align vertical centers",
  );
  expect(nameOfAlign({ axis: "x", to: "between" })).toBe(
    "Distribute horizontally",
  );
});
