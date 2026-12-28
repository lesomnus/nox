import { expect, it } from "vitest";
import { Round } from "./round";

const take = (round: Round, length: number, count = Infinity) => {
  const turns: number[] = [];
  while (turns.length < count) {
    const at = round.next(length);
    if (at === undefined) break;
    turns.push(at);
  }
  return turns;
};

it("gives everything a turn again after it was interrupted", () => {
  const round = new Round();
  round.begin(4);
  expect(take(round, 4, 3)).toEqual([0, 1, 2]);
  expect(round.done).toBe(false);
  round.begin(4);
  expect(take(round, 4)).toEqual([3, 0, 1, 2]);
  expect(round.done).toBe(true);
});

it("goes on with a list that became another one", () => {
  const round = new Round();
  round.begin(5);
  take(round, 5, 4);
  expect(take(round, 0)).toEqual([]);
  round.begin(2);
  expect(take(round, 2).sort()).toEqual([0, 1]);
});
