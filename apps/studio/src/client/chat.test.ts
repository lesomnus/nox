import { expect, it } from "vitest";
import {
  reduceChat,
  workedUntil,
  taskOfTurn,
  type ChatEvent,
  type ChatTurn,
} from "./chat";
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

it("ends a step that was running when the person stopped the turn", () => {
  const id = { turn: 1 };
  const events = [
    { ...id, type: "turn", prompt: "Go", selection: null },
    { ...id, type: "tool", call: "a", title: "Read", state: "done" },
    { ...id, type: "tool", call: "b", title: "Edit", state: "running" },
    { ...id, type: "done", outcome: "cancelled" },
  ] as unknown as ChatEvent[];
  const [{ parts }] = events.reduce(reduceChat, [] as ChatTurn[]);
  expect(parts).toMatchObject([{ state: "done" }, { state: "stopped" }]);
});

it("shows a thought until something is said or done, and how long it took", () => {
  const id = { turn: 1 };
  const events = [
    { ...id, type: "turn", prompt: "Go", selection: null, at: 1000 },
    { ...id, type: "thought", delta: "The gap " },
    { ...id, type: "thought", delta: "is wide." },
    // A call that is still being written, and then the whole of it.
    { ...id, type: "tool", call: "a", title: "Writing", state: "running" },
    { ...id, type: "tool", call: "a", title: "Edited", state: "running" },
    { ...id, type: "thought", delta: "Good." },
    { ...id, type: "text", delta: "Done." },
    { ...id, type: "done", outcome: "review", at: 3500 },
  ] as unknown as ChatEvent[];
  const seen: string[] = [];
  let turns: ChatTurn[] = [];
  for (const event of events) {
    turns = reduceChat(turns, event);
    seen.push(turns[0].thought);
  }
  expect(seen).toEqual([
    "",
    "The gap ",
    "The gap is wide.",
    "",
    "",
    "Good.",
    "",
    "",
  ]);
  expect(turns[0]).toMatchObject({
    startedAt: 1000,
    endedAt: 3500,
    // Whoever looks later finds it before what it led to.
    parts: [
      { type: "thought", text: "The gap is wide." },
      { type: "tool", title: "Edited" },
      { type: "thought", text: "Good." },
      { type: "text", text: "Done." },
    ],
  });
});

it("tells the work of a turn from the waits for the person", () => {
  const task = { type: "task", task: "t1", state: "editing" };
  const events = [
    { type: "turn", prompt: "Go", selection: null, at: 1000 },
    { ...task, asksScope: false, at: 2000 },
    { ...task, asksScope: true, at: 5000 },
    { ...task, asksScope: true, at: 6000 },
    { ...task, asksScope: false, at: 65_000 },
    { ...task, asksScope: true, at: 70_000 },
    { type: "done", outcome: "cancelled", at: 71_000 },
  ].map((event) => ({ turn: 1, ...event })) as unknown as ChatEvent[];
  const at = (count: number) =>
    events.slice(0, count).reduce(reduceChat, [])[0];
  expect(workedUntil(at(2), 3000)).toBe(2000);
  // The clock stands while a question is open.
  expect(at(4)).toMatchObject({ waited: 0, waitsSince: 5000 });
  expect(workedUntil(at(4), 60_000)).toBe(4000);
  expect(at(5)).toMatchObject({ waited: 60_000, waitsSince: null });
  expect(at(7)).toMatchObject({ waited: 61_000, waitsSince: null });
  expect(workedUntil(at(7), 71_000)).toBe(9000);
});
