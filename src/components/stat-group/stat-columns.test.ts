import { expect, it } from "vitest";
import { statColumns } from "./stat-columns";

it.each([
  // count, room, columns
  [8, 8, 8],
  [8, 5, 4],
  [8, 3, 2],
  [8, 2, 2],
  [5, 5, 5],
  [5, 4, 3],
  [5, 3, 3],
  [5, 2, 2],
  [6, 5, 3],
  [7, 6, 5],
  [7, 3, 3],
  [3, 8, 3],
  [4, 1, 1],
  [0, 3, 1],
])("puts %i with room for %i into lines of %i", (count, room, columns) => {
  expect(statColumns(count, room)).toBe(columns);
});
