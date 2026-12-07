import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import styles from "./duration-display.module.css";
import { DurationDisplay, formatDurationParts } from "./duration-display";
describe("duration parts", () => {
  it("uses days, hours and minutes without rounding countdowns down early", () => {
    expect(formatDurationParts((6 * 1440 + 23 * 60 + 59) * 60_000)).toEqual([
      "6",
      "23",
      "59",
    ]);
    expect(formatDurationParts(1, "ceil")).toEqual(["0", "0", "1"]);
    expect(formatDurationParts(1)).toEqual(["0", "0", "0"]);
    expect(formatDurationParts(-1)).toEqual(["0", "0", "0"]);
  });
  it("keeps missing and overflowing values within nine cells", () => {
    expect(formatDurationParts(undefined)).toEqual(["--", "--", "--"]);
    expect(formatDurationParts(Infinity)).toEqual(["--", "--", "--"]);
    expect(formatDurationParts(100 * 86400_000)).toEqual(["++", "--", "--"]);
  });
});

describe("duration display", () => {
  it.each([
    [12, 2],
    [0, 2],
    [60, 1],
    [1440 + 12, 0],
  ])("dims only leading units for %i minutes", (minutes, leadingUnits) => {
    for (const motion of ["none", "slide"] as const) {
      const html = renderToStaticMarkup(
        createElement(DurationDisplay, {
          durationMs: minutes * 60_000,
          motion,
        }),
      );
      expect(html.split(`class="${styles.leadingUnit}"`)).toHaveLength(
        leadingUnits + 1,
      );
    }
  });
});
