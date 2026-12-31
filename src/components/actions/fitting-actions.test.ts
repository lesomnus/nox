import { expect, it } from "vitest";
import { fittingActions } from "./fitting-actions";

const fit = (room: number, kept = [false, false, false], always = false) =>
  fittingActions([100, 100, 100], kept, room, 8, 36, always)
    .map((shown) => (shown ? "+" : "-"))
    .join("");

it("shows all that have room, without a place for a menu", () => {
  expect(fit(316)).toBe("+++");
  expect(fit(315)).toBe("++-");
});
it("takes the last ones first, with room for the menu", () => {
  expect(fit(252)).toBe("++-");
  expect(fit(251)).toBe("+--");
  expect(fit(36)).toBe("---");
});
it("keeps the main action wherever it is", () => {
  expect(fit(200, [false, false, true])).toBe("--+");
  expect(fit(0, [true, false, false])).toBe("+--");
});
it("counts the menu when something is always in it", () => {
  expect(fit(316, undefined, true)).toBe("++-");
  expect(fit(360, undefined, true)).toBe("+++");
});
