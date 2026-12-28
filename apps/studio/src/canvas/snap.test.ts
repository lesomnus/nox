import { expect, it } from "vitest";
import { snapBox } from "./snap";

const box = { x: 97, y: 40, width: 50, height: 20 };

it("moves a box to a line of a ruler", () => {
  const { offset, guides } = snapBox(box, [], 4, { x: [100], y: [] });
  expect(offset).toEqual({ x: 3, y: 0 });
  expect(guides).toEqual([{ axis: "x", at: 100, start: 40, end: 60 }]);
  // The other edge and the centre stop there as well.
  expect(snapBox(box, [], 4, { x: [149], y: [51] }).offset).toEqual({
    x: 2,
    y: 1,
  });
});

it("leaves one alone that is too far away", () => {
  expect(snapBox(box, [], 4, { x: [104], y: [] }).offset.x).toBe(0);
  expect(snapBox(box, [], 4).offset).toEqual({ x: 0, y: 0 });
});
