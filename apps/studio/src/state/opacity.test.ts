import { expect, it } from "vitest";
import { opacityOf } from "./opacity";

it.each([
  ["1", 0.1],
  ["9", 0.9],
  ["0", 1],
  ["25", 0.25],
  ["05", 0.05],
  ["00", 0],
])("%s is an opacity of %s", (digits, opacity) => {
  expect(opacityOf(digits)).toBe(opacity);
});
