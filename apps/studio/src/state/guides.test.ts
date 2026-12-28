import { expect, it } from "vitest";
import { readGuides, withGuide } from "./guides";

const guides = { x: [10, 20], y: [5] };
it("adds, moves and removes a line", () => {
  expect(withGuide(guides, "x", undefined, 30)).toEqual({
    x: [10, 20, 30],
    y: [5],
  });
  expect(withGuide(guides, "x", 10, 12)).toEqual({ x: [20, 12], y: [5] });
  // On top of another one, the two become one.
  expect(withGuide(guides, "x", 10, 20)).toEqual({ x: [20], y: [5] });
  expect(withGuide(guides, "y", 5, undefined)).toEqual({ x: [10, 20], y: [] });
});
it("reads only places from the storage", () => {
  expect(readGuides({ x: [1, "2", null, 1, 3.5, 1e9, -4], y: "no" })).toEqual({
    x: [1, -4],
    y: [],
  });
  expect(readGuides({})).toEqual({ x: [], y: [] });
});
