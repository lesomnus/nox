import { expect, it } from "vitest";
import { askedFor, describeEdit, Layers, said } from "./steps";

const layer = (id: string, depth: number, name: string, label?: string) => ({
  id,
  depth,
  name,
  ...(label && { label }),
});
const layers = [
  layer("n0", 0, "Stack"),
  layer("n1", 1, "Section"),
  layer("n2", 2, "SectionHeading", "Billing"),
  layer("n3", 2, "Stack"),
  layer("n4", 3, "Text", "Plan"),
  layer("n5", 1, "Section"),
  layer("n6", 2, "SectionHeading", "Members"),
  layer("n7", 2, "Text", "Lin Park"),
  layer("n8", 1, "Divider"),
  layer("h0", 1, "div"),
];
const tell = (...commands: unknown[]) => {
  const { steps, groups } = describeEdit({ commands }, layers);
  // Every step is in one group.
  expect(groups.flatMap((g) => g.steps).sort((a, b) => a - b)).toEqual(
    steps.map((_, i) => i),
  );
  return groups.map((g) => g.text);
};
const set = (id: string, name: string, value: unknown, path?: unknown[]) => ({
  type: "set",
  id,
  name,
  value,
  ...(path && { path }),
});

it("tells which classes came and went", () => {
  const classes = (more: object) => ({ type: "class", id: "n8", ...more });
  expect(tell(classes({ add: ["p-4", "m-2"] }))).toEqual([
    "Added classes p-4 m-2 on Divider",
  ]);
  expect(tell(classes({ add: ["p-6"], remove: ["p-4"] }))).toEqual([
    "Added class p-6 and removed class p-4 on Divider",
  ]);
});

it("names the layer that a step is about", () => {
  const each = (...commands: unknown[]) =>
    describeEdit({ commands }, layers).steps;
  expect(
    each(
      set("n8", "gap", 8),
      set("n3", "gap", "lg"),
      set("n7", "content", "Hello\n there"),
      { type: "remove", id: "n7" },
      { type: "insert", id: "n5", name: "nox.preset.Avatar", index: 1 },
      { type: "insert", id: "n8", name: "/src/card#Card" },
      { type: "reparent", id: "n7", parent: "n3" },
      { type: "wrap", id: "n4", name: "Box" },
      { type: "remove", id: "gone" },
      { type: "extract", id: "n6", to: "n7", name: "Row" },
      { type: "expose", id: "n7", name: "content", as: "person" },
      { type: "add_const", code: "const ROWS = [];" },
      { type: "replace_body", symbol: "Card.save", code: "{}" },
    ),
  ).toEqual([
    "Changed gap to 8 on Divider",
    "Changed gap to lg on Stack with “Plan”",
    "Changed the text of Text “Lin Park” to “Hello there”",
    "Removed Text “Lin Park”",
    "Added Avatar after SectionHeading “Members”",
    "Added Card to Divider",
    "Moved Text “Lin Park” into Stack with “Plan”",
    "Put Box around Text “Plan”",
    "Removed an element",
    "Made SectionHeading “Members” and what follows a component, `Row`",
    "Made the text of Text “Lin Park” a property of its component, `person`",
    "Added `ROWS` to the file",
    "Rewrote `Card.save`",
  ]);
});

it("prints every kind of value as somebody reads it", () => {
  const rule = { width: 600, direction: "column", gap: 8 };
  expect(tell(set("n8", "below", [rule]))).toEqual([
    "Changed Divider below 600: column, gap 8",
  ]);
  expect(
    tell({ type: "list", id: "n8", name: "below", op: "insert", value: rule }),
  ).toEqual(["Changed Divider below 600: column, gap 8"]);
  expect(
    tell({
      type: "set_attribute",
      id: "n8",
      name: "below",
      code: '{ width: 480, direction: "column", align: "stretch" }',
    }),
  ).toEqual(["Changed Divider below 480: column, align stretch"]);
  expect(tell(set("n8", "below", 400, [0, "width"]))).toEqual([
    "Changed Divider to follow its rule below 400",
  ]);
  expect(tell(set("n8", "below", "row", [0, "direction"]))).toEqual([
    "Changed direction for narrow widths to row on Divider",
  ]);
  expect(tell(set("n8", "columns", ["1fr", 200]))).toEqual([
    "Changed columns to 1fr 200 on Divider",
  ]);
  expect(tell(set("h0", "style", { padding: 12, margin: 0 }))).toEqual([
    "Changed style to padding 12, margin 0 on div",
  ]);
  expect(tell(set("h0", "style", 12, ["padding"]))).toEqual([
    "Changed padding to 12 on div",
  ]);
  expect(tell(set("n7", "truncate", true))).toEqual([
    "Turned on truncate on Text “Lin Park”",
  ]);
  expect(
    tell({ type: "set_attribute", id: "n8", name: "onClick", code: "go" }),
  ).toEqual(["Set onClick on Divider"]);
  expect(said([{ a: { b: [1, { c: null }] } }])).not.toContain("object");
});

it("tells steps that are alike at once", () => {
  const text = (id: string) => ({
    type: "paste",
    id,
    index: 1,
    source: '<Text variant="muted">Why it is here</Text>',
  });
  expect(tell(text("n1"), text("n5"))).toEqual([
    "Added 2 texts after the section headings",
  ]);
  expect(tell({ ...text("n1"), index: 0 }, text("n5"))).toHaveLength(2);
  expect(
    tell(
      { type: "remove", id: "n4" },
      { type: "remove", id: "n8" },
      { type: "remove", id: "n7" },
    ),
  ).toEqual(["Removed 2 texts", "Removed Divider"]);
  // First what one element gets, and then all elements that get the same.
  expect(
    tell(
      set("n4", "size", "xs"),
      set("n7", "size", "xs"),
      { type: "unset", id: "n4", name: "color" },
      { type: "unset", id: "n7", name: "color" },
      set("n8", "gap", 4),
      set("n8", "padding", 8),
    ),
  ).toEqual([
    "Changed size to xs and reset color on 2 texts",
    "Changed gap to 4 and padding to 8 on Divider",
  ]);
  const names = ["Table", "TableRow", "TableCell", "TableHead", "TableBody"];
  expect(
    tell(
      ...names.map((name) => ({
        type: "add_import",
        module: "@lesomnus/nox",
        name,
      })),
      { type: "add_import", module: "react", name: "useState" },
      { type: "add_state", component: "Team", name: "a" },
      { type: "add_state", component: "Team", name: "b" },
      { type: "replace_range", range: "r1", code: "" },
      { type: "batch", commands: [{ type: "replace_range" }] },
    ),
  ).toEqual([
    "Imported `Table`, `TableRow`, `TableCell` and 2 more from @lesomnus/nox",
    "Imported `useState` from react",
    "Added state `a` and `b` to Team",
    "Rewrote 2 parts of the code",
  ]);
});

it("survives what a model may send", () => {
  const nothing = { steps: [], groups: [] };
  expect(describeEdit(undefined, layers)).toEqual(nothing);
  expect(describeEdit({ commands: "no" }, layers)).toEqual(nothing);
  expect(tell({}, null, 3)).toEqual(["Rewrote 3 parts of the code"]);
  expect(tell({ type: "insert", index: 3 })).toEqual([
    "Added an element to an element",
  ]);
  const known = new Layers();
  known.hear("no JSON");
  known.hear('{"layers":[]}');
  expect(known.of("r")).toEqual([]);
});

it("knows layers from the answers of the tools until the file is read", () => {
  const known = new Layers();
  known.hear(
    JSON.stringify({
      revision: "r1",
      layers: [
        { id: "n0", name: "Text", depth: 0, properties: { content: "Hi" } },
      ],
    }),
  );
  expect(known.of("r1")).toEqual([layer("n0", 0, "Text", "Hi")]);
});

it("follows the layers of an edit that tells only what changed", () => {
  const known = new Layers();
  known.hear(
    JSON.stringify({
      revision: "r1",
      layers: ["n0 Stack :3", "  n1 Text :4 [scope: template]", "  n2 Box :5"],
    }),
  );
  expect(known.of("r1")).toEqual([
    layer("n0", 0, "Stack"),
    layer("n1", 1, "Text"),
    layer("n2", 1, "Box"),
  ]);
  const edited = {
    revision: "r2",
    layers: [{ id: "n1", name: "Button", depth: 1, new: true }],
    renumbered: ["n2 -> n3"],
    removed: ["n1"],
  };
  known.hear(JSON.stringify(edited), "r1");
  expect(known.of("r2")).toEqual([
    layer("n0", 0, "Stack"),
    layer("n1", 1, "Button"),
    layer("n3", 1, "Box"),
  ]);
});

it("says what a request for permission is about", () => {
  expect(
    askedFor({
      targets: [
        { path: "src/plans.tsx", components: ["PlanCard"] },
        { path: "src/theme.css" },
      ],
      code: ["jsx", "logic"],
      imports: ["react"],
    }),
  ).toBe(
    "changes to PlanCard and theme.css, custom elements, interactive behavior and imports from react",
  );
  // Without what the task may do already.
  const allowed = {
    targets: [{ path: "src/plans.tsx", components: ["Plans"] }],
    operations: ["set" as const],
    code: ["jsx" as const],
    imports: [],
  };
  const again = {
    targets: [{ path: "src/plans.tsx", components: ["PlanCard", "Plans"] }],
    operations: ["set"],
    code: ["jsx"],
  };
  expect(askedFor(again, allowed)).toBe("changes to PlanCard");
  expect(askedFor({ code: ["logic"] }, allowed)).toBe("interactive behavior");
  const file = { targets: [{ path: "src/plans.tsx" }] };
  expect(askedFor(file, allowed)).toBe("changes to plans.tsx");
  expect(askedFor({})).toBe("more changes");
  expect(askedFor(undefined)).toBe("more changes");
});

it("says where a layer goes that stays in its container", () => {
  const cell = {
    ...layer("n0", 0, "TableCell"),
    fields: [
      { name: "content.0", value: "\n  Atlas " },
      { name: "content.2", locked: "{role}" },
    ],
  };
  const known = [
    cell,
    { ...layer("n1", 1, "Avatar", "Mina"), index: 1 },
    { ...layer("n2", 1, "Badge"), index: 3 },
    layer("n3", 0, "Stack"),
  ];
  const move = (parent: string, index?: number, all: typeof known = known) =>
    describeEdit(
      { commands: [{ type: "reparent", id: "n1", parent, index }] },
      all,
    ).groups[0].text;
  expect(move("n0", 0)).toBe("Moved Avatar “Mina” before the text “Atlas”");
  expect(move("n0", 2)).toBe("Moved Avatar “Mina” before the text “{role}”");
  expect(move("n0", 3)).toBe("Moved Avatar “Mina” before Badge");
  expect(move("n0")).toBe("Moved Avatar “Mina” to the end of TableCell");
  expect(move("n3", 0)).toBe("Moved Avatar “Mina” into Stack");
  // An answer to an edit tells no places.
  const [first, avatar] = known;
  const bare = [first, avatar].map(({ id, name, depth }) => ({
    ...{ id, name, depth },
  }));
  expect(move("n0", 0, bare as typeof known)).toBe(
    "Moved Avatar to another place in TableCell",
  );
});
