import { expect, it } from "vitest";
import { taskOfTurn, type ChatTurn } from "./chat";
import type { ServerState } from "./state";

const turn = (number: number, prompt: string, task: string) =>
  ({ turn: number, prompt, task }) as ChatTurn;
const server = (id: string, summary: string) =>
  ({ tasks: [{ id, summary }] }) as unknown as ServerState;

it("finds the task of a turn, also when a later message went on with it", () => {
  const turns = [turn(1, "Add a button", "t-1"), turn(2, "Bigger", "t-1")];
  const state = server("t-1", "Add a button");
  for (const each of turns)
    expect(taskOfTurn(state, turns, each)).toBe(state.tasks[0]);
});

it("does not take the task of somebody else after a server restart", () => {
  // The IDs start again, so t-1 is about something new.
  const turns = [turn(1, "Add a button", "t-1")];
  expect(taskOfTurn(server("t-1", "Make it blue"), turns, turns[0])).toBe(
    undefined,
  );
  expect(taskOfTurn(server("t-2", "Add a button"), turns, turns[0])).toBe(
    undefined,
  );
});
