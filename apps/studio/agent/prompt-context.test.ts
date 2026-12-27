import { expect, it } from "vitest";
import type { ChatEvent } from "../src/client/chat";
import { buildPrompt, standing, toolPlaces } from "./prompt";

it("tells what the person points at", () => {
  const prompt = buildPrompt("Align these", null, [], {
    mentions: [
      { kind: "layer", path: "a.tsx", node: "n2", name: "Text" },
      { kind: "file", path: "b.tsx", write: false },
      { kind: "file", path: "c.tsx", write: true },
    ],
    images: 2,
    again: true,
  });
  expect(prompt).toContain("- Text (node n2) of a.tsx");
  expect(prompt).toContain("- the file b.tsx, only to read");
  expect(prompt).toContain("- the file c.tsx, which you may change");
  expect(prompt).toContain("attached the 2 pictures above");
  expect(prompt).toContain("saved outside Studio");
  expect(prompt.endsWith("Align these")).toBe(true);
});

it("tells an element from others of its name", () => {
  const selection = { path: "a.tsx", node: "x1", name: "PlanCard" };
  const told = buildPrompt(
    "Change this",
    { ...selection, component: "Plans" },
    [],
    {
      line: 35,
      tag: '<PlanCard name="Team" />',
    },
  );
  expect(told).toContain(
    'PlanCard (node x1, line 35: `<PlanCard name="Team" />`) in Plans of a.tsx.',
  );
});

it("does not repeat messages that were replaced", () => {
  const turn = (id: number, prompt: string, replaces?: number): ChatEvent => ({
    id,
    turn: id,
    type: "turn",
    prompt,
    selection: null,
    replaces,
  });
  const events = [turn(1, "one"), turn(2, "two"), turn(3, "three", 2)];
  expect(standing(events).map((e) => e.turn)).toEqual([1, 3]);
  const prompt = buildPrompt("four", null, standing(events));
  expect(prompt).toContain("Person: three");
  expect(prompt).not.toContain("two");
});

it("follows the layers of an edit to its new version", () => {
  const input = {
    path: "a.tsx",
    commands: [
      { type: "add_state", component: "A", name: "x" },
      { type: "set", id: "n1", name: "gap", value: 1 },
      { type: "remove", id: "n2" },
    ],
  };
  const result = JSON.stringify({
    revision: "r2",
    renumbered: ["n0..n1 -> n2..n3"],
    removed: ["n2"],
  });
  expect(toolPlaces("studio_edit", input, result)).toEqual({
    path: "a.tsx",
    revision: "r2",
    nodes: [null, "n3", null],
  });
  const added = {
    path: "a.tsx",
    commands: [{ type: "insert_jsx", id: "n0", code: "<Button>Go</Button>" }],
  };
  const layers = [
    { id: "n1", name: "Button" },
    { id: "n2", name: "Button", new: true },
  ];
  const answer = JSON.stringify({ revision: "r2", layers });
  expect(toolPlaces("studio_edit", added, answer)?.nodes).toEqual(["n2"]);
  const pasted = {
    path: "a.tsx",
    commands: [{ type: "paste", id: "n0", source: "<Button>Go</Button>" }],
  };
  expect(toolPlaces("studio_edit", pasted, answer)?.nodes).toEqual(["n2"]);
  expect(toolPlaces("studio_edit", input, "broken")).toBeUndefined();
});
