import { expect, it } from "vitest";
import {
  layerNames,
  toolAnswer,
  toolSteps,
  toolTargets,
  toolTitle,
} from "./prompt";

const names = layerNames(
  JSON.stringify({
    path: "a.tsx",
    layers: [
      { id: "n0", name: "Stack" },
      { id: "n1", name: "Text" },
    ],
  }),
  new Map(),
);
const steps = (...commands: unknown[]) =>
  toolSteps("studio_edit", { path: "a.tsx", commands }, names);

it("tells what an edit does by the names of the elements", () => {
  expect(
    steps(
      { type: "set", id: "n0", name: "gap", value: 8 },
      { type: "set", id: "n1", name: "content", value: "Hello\n there" },
      {
        type: "batch",
        commands: [
          { type: "wrap", id: "n1", name: "Box" },
          { type: "wrap", id: "n1", name: "Box", to: "n2" },
          { type: "unwrap", id: "n0" },
          { type: "retag", id: "n0", name: "Grid" },
          { type: "paste", id: "n0", source: "<Text>Hi</Text>" },
          { type: "remove", id: "n9" },
        ],
      },
      { type: "extract", id: "n1", to: "n2", name: "Row" },
      { type: "expose", id: "n1", name: "content", as: "label" },
      { type: "replace_body", symbol: "Card.save", code: "{}" },
    ),
  ).toEqual([
    "Changed gap on Stack to 8",
    "Changed the text of Text to “Hello there”",
    "Put Box around Text",
    "Put Box around Text and its siblings",
    "Removed Stack and kept its content",
    "Turned Stack into Grid",
    "Added Text to Stack",
    "Removed an element",
    "Made a component Row of Text and its siblings",
    "Made the text of Text the property label of its component",
    "Rewrote `Card.save`",
  ]);
});

it("survives what a model may send", () => {
  expect(toolSteps("studio_edit", undefined, names)).toEqual([]);
  expect(steps({})).toEqual(["Rewrote a part of the code"]);
  expect(layerNames("no JSON", names)).toEqual(names);
  expect(toolTitle("studio_undo", {})).toBe("Took back the last edit");
  expect(toolTitle("studio_undo", { steps: 2 })).toBe(
    "Took back the last 2 edits",
  );
  expect(toolTitle("studio_read", { path: "src/a/card.tsx" })).toBe(
    "Read card.tsx",
  );
});

it("adds the answer of the person to a question", () => {
  const answer = (text: string) =>
    toolAnswer("studio_request_scope", JSON.stringify({ answer: text }));
  expect(answer("denied")).toBe("You refused");
  expect(answer("none yet")).toBeUndefined();
  expect(toolAnswer("studio_read", "{}")).toBeUndefined();
});

it("knows the names of the elements after an edit that tells only what changed", () => {
  const read = {
    path: "a.tsx",
    layers: ["n0 Stack :3", "  n1 Text :4 [scope: template]", "  n2 Box :5"],
  };
  const first = layerNames(JSON.stringify(read), names);
  expect([...first.get("a.tsx")!]).toEqual([
    ["n0", "Stack"],
    ["n1", "Text"],
    ["n2", "Box"],
  ]);
  const edited = {
    path: "a.tsx",
    revision: "r2",
    layers: [{ id: "n1", name: "Button", new: true }],
    renumbered: ["n2 -> n3"],
    removed: ["n1"],
  };
  const then = layerNames(JSON.stringify(edited), first);
  expect(Object.fromEntries(then.get("a.tsx")!)).toEqual({
    n0: "Stack",
    n1: "Button",
    n3: "Box",
  });
  // A check changes nothing.
  const checked = { ...edited, valid: true };
  expect(layerNames(JSON.stringify(checked), first)).toEqual(first);
});

it("does not show a check as an edit", () => {
  const commands = [{ type: "set", id: "n0", name: "gap", value: 8 }];
  const input = { path: "a.tsx", revision: "r1", commands, dry_run: true };
  expect(toolTitle("studio_edit", input)).toBe("Checked 1 change to a.tsx");
  expect(toolSteps("studio_edit", input, names)).toEqual([]);
  expect(toolTargets("studio_edit", input)).toBeUndefined();
});
