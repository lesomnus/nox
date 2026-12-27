import { expect, it } from "vitest";
import { layerNames, toolAnswer, toolSteps, toolTitle } from "./prompt";

const names = layerNames(
  JSON.stringify({
    layers: [
      { id: "n0", name: "Stack" },
      { id: "n1", name: "Text" },
    ],
  }),
)!;
const steps = (...commands: unknown[]) =>
  toolSteps("studio_edit", { commands }, names);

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
  expect(layerNames("no JSON")).toBeUndefined();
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
