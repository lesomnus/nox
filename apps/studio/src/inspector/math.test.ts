import { expect, it } from "vitest";
import { calculate } from "./math";

it("calculates simple math", () => {
  expect(calculate("8+8")).toBe(16);
  expect(calculate("24 * 2")).toBe(48);
  expect(calculate("100/3")).toBeCloseTo(33.333);
  expect(calculate("2+3*4-1")).toBe(13);
  expect(calculate("(2+3)*-4")).toBe(-20);
  expect(calculate("8-4-2")).toBe(2);
});
it("leaves everything else alone", () => {
  for (const text of ["", "8", "-5", "1.5", "8+", "*8", "(8", "8)", "1/0"])
    expect(calculate(text), text).toBeUndefined();
  for (const text of ["8px+2", "1.2.3+4", "calc(8+8)", "a+b", "()+1"])
    expect(calculate(text), text).toBeUndefined();
});
