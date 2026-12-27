import { expect, test } from "vitest";
import { reduceChat } from "../client/chat";
import { costOf } from "./cost";

test("a cost that nobody is billed for says so", () => {
  expect(costOf({})).toBeUndefined();
  expect(costOf({ cost: 0.004 })).toBe("under $0.01");
  expect(costOf({ cost: 0.171 })).toBe("about $0.17");
  expect(costOf({ cost: 0.171, plan: true })).toBe("about $0.17 at API prices");
});

test("the conversation keeps whether a plan covers the cost", () => {
  const at = { turn: 1, prompt: "Hi", selection: null };
  const begun = reduceChat([], { id: 1, type: "turn", ...at });
  const usage = { input: 5, output: 2, cost: 0.17, plan: true };
  const [turn] = reduceChat(begun, { id: 2, turn: 1, type: "usage", ...usage });
  expect(turn.usage).toEqual(usage);
});
