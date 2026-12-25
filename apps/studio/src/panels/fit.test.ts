import { describe, expect, it } from "vitest";
import { CANVAS_MIN, fitPanels, LINE, type Widths } from "./fit";

const canvas = (width: number, fitted: Widths) =>
  Object.values(fitted).reduce(
    (rest, size) => (size === undefined ? rest : rest - size - LINE),
    width,
  );

describe("fitting panels", () => {
  it("keeps what was chosen where there is room", () => {
    const wanted = { left: 248, right: 300, aside: 340 };
    expect(fitPanels(1440, wanted)).toEqual(wanted);
  });
  it("shrinks panels before the canvas", () => {
    const fitted = fitPanels(1000, { left: 300, right: 480 });
    expect(fitted).toEqual({ left: 300, right: 370 });
    expect(canvas(1000, fitted)).toBe(CANVAS_MIN);
  });
  it("gives up the second column when both do not fit", () => {
    const fitted = fitPanels(1024, { left: 248, right: 300, aside: 340 });
    expect(fitted.aside).toBeUndefined();
    expect(fitted.right).toBe(300);
  });
  it("always leaves room for the canvas from 800 pixels on", () => {
    for (let width = 800; width < 2000; width += 7)
      for (const right of [undefined, 240, 480])
        for (const aside of [undefined, 280, 640])
          expect(
            canvas(width, fitPanels(width, { left: 420, right, aside })),
          ).toBeGreaterThanOrEqual(CANVAS_MIN);
  });
});
