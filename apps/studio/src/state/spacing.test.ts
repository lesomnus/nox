import { describe, expect, it } from "vitest";
import { themeTokens } from "../../../../src/primitives/tokens";
import { inspect } from "../source/tsx";
import { readModel } from "./html";
import { paddingMode, simplify } from "./padding";
import { spotFor, valueAt, type Part } from "./spacing";
import type { Value } from "./store";
import { withPartValue } from "./shorthand";

const layerOf = (tag: string) => {
  const source = `import { Box, Stack } from "@lesomnus/nox";\nexport default () => ${tag};`;
  return readModel(inspect(source, "a.tsx").wire, source).layers[0];
};
const px = (value: Value) => (typeof value === "number" ? value : NaN);
/** The property and the value that a drag to 30 pixels writes. */
function drag(tag: string, part: Part, now?: number, alike = false) {
  const spot = spotFor(
    layerOf(tag),
    part,
    now === undefined
      ? undefined
      : {
          fits: (value) => (px(value) || parseFloat(String(value))) === now,
          alike,
        },
  );
  return spot.locked ? "locked" : [spot.name, valueAt(spot, 30)];
}

describe("where a padding or a gap comes from", () => {
  const [left, right] = [{ padding: "left" }, { padding: "right" }] as const;
  const [top, bottom] = [{ padding: "top" }, { padding: "bottom" }] as const;
  it.each<[string, Part, [string, Value] | "locked"]>([
    ["<Box padding={8} />", left, ["padding", 30]],
    ['<Box padding="8px 24px" />', left, ["padding", "8px 30px"]],
    ['<Box padding="8px 24px" />', bottom, ["padding", "30px 24px"]],
    ['<Box padding="1px 2px 3px" />', right, ["padding", "1px 30px 3px"]],
    ['<Box padding="1px 2px 3px" />', bottom, ["padding", "1px 2px 30px"]],
    [
      '<Box padding="1px 2px 3px 4px" />',
      left,
      ["padding", "1px 2px 3px 30px"],
    ],
    [
      '<Box padding="calc(1px + 1%) 2em" />',
      left,
      ["padding", "calc(1px + 1%) 30px"],
    ],
    [
      '<Box padding="8px" paddingX="1px 2px" />',
      right,
      ["paddingX", "1px 30px"],
    ],
    ["<Box padding={8} paddingLeft={x} />", left, "locked"],
    ["<Box padding={8} paddingLeft={x} />", right, ["padding", 30]],
    [
      '<Box padding={8} style={{ padding: "4px 20px" }} />',
      left,
      ["style/padding", "4px 30px"],
    ],
    [
      "<Box paddingX={8} style={{ paddingLeft: 1 }} />",
      left,
      ["style/paddingLeft", 30],
    ],
    [
      "<Box paddingX={8} style={{ paddingLeft: 1 }} />",
      right,
      ["paddingX", 30],
    ],
    ['<div style={{ padding: "4px 20px" }} />', top, ["padding", "30px 20px"]],
    ['<Stack gap="8px 24px" />', { gap: "x" }, ["gap", "8px 30px"]],
    ['<Stack gap="8px 24px" />', { gap: "y" }, ["gap", "30px 24px"]],
    ["<Stack gap={4} style={{ gap: 9 }} />", { gap: "y" }, ["style/gap", 30]],
    ["<Stack />", { gap: "y" }, ["gap", 30]],
  ])("%s %o", (tag, part, wanted) => {
    expect(drag(tag, part)).toEqual(wanted);
  });
  it("does not trust a property that something else wins over", () => {
    // The later one of the two wins in CSS.
    const both = "<div style={{ paddingLeft: 4, padding: 8 }} />";
    expect(drag(both, left, 8)).toEqual(["padding", 30]);
    expect(drag(both, left, 4)).toEqual(["paddingLeft", 30]);
    expect(drag("<Box padding={8} />", left, 12)).toEqual(["paddingLeft", 30]);
    const box = '<Box className="card" />';
    expect(drag(box, left, 12)).toEqual(["style/paddingLeft", 30]);
    expect(drag(box, left, 12, true)).toEqual(["style/padding", 30]);
    // A list has a padding on one side by itself.
    expect(drag("<ul />", left, 40)).toEqual(["paddingLeft", 30]);
  });
});

describe("a padding with several values in the inspector", () => {
  const base = (value: string) =>
    layerOf(`<Box padding="${value}" />`).fields.find(
      (f) => f.name === "padding",
    )!;
  it.each([
    ["8px 24px", "X", 26, "8px 26px"],
    ["8px 24px", "Y", 0, "0 24px"],
    ["8px 24px", "Left", 26, "8px 24px 8px 26px"],
    ["1px 2px 3px", "Bottom", 1, "1px 2px 1px"],
    ["1px 2px 3px 4px", "Top", "lg", `${themeTokens.space.lg} 2px 3px 4px`],
  ])("%s with %s %s", (value, part, next, wanted) => {
    expect(withPartValue(base(value), part, next)).toBe(wanted);
  });
  it("shows as many fields as there are values", () => {
    const mode = (tag: string) => paddingMode(layerOf(tag));
    expect(mode('<Box padding="8px" />')).toBe("all");
    expect(mode('<Box padding="8px 24px" />')).toBe("axes");
    expect(mode('<Box padding="8px 24px 4px" />')).toBe("sides");
    expect(mode('<Box paddingX="8px 24px" />')).toBe("sides");
  });
  it("keeps the value of a side when there are fewer fields", () => {
    const less = (tag: string, to: "all" | "axes") =>
      JSON.parse(JSON.stringify(simplify(layerOf(tag), to)));
    expect(less('<Box padding="8px 24px" paddingLeft={5} />', "axes")).toEqual({
      paddingX: 5,
      paddingY: 8,
    });
    expect(less('<Box padding="8px 24px" />', "all")).toEqual({ padding: 24 });
  });
});
