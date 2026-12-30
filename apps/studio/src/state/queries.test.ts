import { describe, expect, it } from "vitest";
import { inspectSheet } from "../source/sheet";
import {
  appliesAt,
  declarationFor,
  keyOf,
  queriesFor,
  queryHeading,
  queryOf,
  queryWords,
  ruleFor,
  whenOf,
  widthFor,
  winnerOver,
} from "./queries";

const css = `@media (min-width: 768px) {
  .card { padding: 32px }
  .card:hover { padding: 33px }
  .row { &:hover { gap: 1px } }
}
.card { padding: 8px }
@media (max-width: 640px) {
  .card { padding: 4px }
}
@layer app {
  .card { padding: 1px }
  .low { padding: 1px }
}
`;
const { layers } = inspectSheet(css, "card.module.css", "").wire;
const wide = "@media (min-width: 768px)";
const narrow = "@media (max-width: 640px)";

describe("the rules of a class", () => {
  it("knows the query around each", () => {
    expect(layers.map((r) => queryOf(layers, r))).toEqual([
      ...[undefined, wide, wide, wide, wide],
      ...[undefined, undefined, narrow],
      ...[undefined, undefined, undefined],
    ]);
  });
  it("takes the one for every width unless a query is named", () => {
    const paddingOf = (query?: string) =>
      ruleFor(layers, "card", query)?.fields[0].value;
    // The first one in the file is another one.
    expect(paddingOf()).toBe("8px");
    expect(paddingOf(wide)).toBe("32px");
    expect(paddingOf(narrow)).toBe("4px");
    expect(paddingOf("@media print")).toBeUndefined();
    expect(ruleFor(layers, "low")).toBeUndefined();
  });
});

it.each([
  [narrow, "Up to 640px", "up to 640px"],
  [wide, "From 768px up", "from 768px up"],
  ["@media (width >= 48rem)", "From 768px up", "from 768px up"],
  [
    "@media(min-width: 600px) and (max-width: 900px)",
    "From 600px up and up to 900px",
    "from 600px up and up to 900px",
  ],
  ["@media (prefers-color-scheme: dark)", "In dark", "in dark"],
  ["@media print", "When printed", "when printed"],
])("says %s in words", (query, heading, words) => {
  expect(queryHeading(query)).toEqual({ words: heading });
  expect(queryWords(query)).toBe(words);
});
it("shows the code of a query that it has no words for", () => {
  const query = "@media (orientation: portrait)";
  expect(queryHeading(query)).toEqual({
    words: "Where a media query applies",
    code: query,
  });
  expect(queryWords(query)).toBe(`in ${query}`);
});

describe("the width of the frame", () => {
  const applies = (query: string, width: number) =>
    appliesAt(whenOf(query), width);
  it("tells whether a rule counts there", () => {
    expect(applies(wide, 767)).toBe(false);
    expect(applies(wide, 768)).toBe(true);
    expect(applies(narrow, 640)).toBe(true);
    expect(applies("@media (width < 640px)", 640)).toBe(false);
    // The width is not all that they ask for.
    const dark = "@media (min-width: 768px) and (prefers-color-scheme: dark)";
    expect(applies(dark, 960)).toBeUndefined();
    expect(applies(dark, 480)).toBe(false);
    expect(applies("@media print", 480)).toBeUndefined();
    expect(applies("@media (orientation: portrait)", 480)).toBeUndefined();
  });
  it.each([
    [wide, 480, 800],
    [narrow, 960, 600],
    ["@media (max-width: 200px)", 480, 200],
    ["@media (width > 800px)", 480, 900],
    ["@media (width < 600px)", 960, 500],
    ["@media (width <= 599.98px)", 960, 500],
    ["@media (min-width: 710px) and (max-width: 790px)", 480, 710],
    ["@media (min-width: 710px) and (max-width: 790px)", 960, 790],
    ["@media (max-width: 159px)", 480, undefined],
    ["@media (min-width: 3000px)", 480, undefined],
    ["@media (min-width: 900px) and (max-width: 600px)", 480, undefined],
  ])("shows %s from %d at %s", (query, now, width) => {
    expect(widthFor(whenOf(query), now)).toBe(width);
    if (width) expect(applies(query, width)).toBe(true);
  });
});

it("finds the declaration that a field is about", () => {
  const all = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"];
  expect(declarationFor(["color", "padding"], all)).toBe("padding");
  expect(declarationFor(["padding-inline", "gap"], all)).toBe("padding-inline");
  expect(declarationFor(["color"], ["color"])).toBe("color");
  expect(declarationFor(["color"], all)).toBeUndefined();
});

const rulesIn = (css: string) =>
  inspectSheet(css, "card.module.css", "").wire.layers;
describe("where a value can go", () => {
  it("offers both sides of what the sheet has, in its own words", () => {
    const rules = rulesIn(`.card { gap: 1px }
@media (max-width:640px) { .row { gap: 1px } }
@media (min-width: 48rem) and (max-width: 900px) { .row { gap: 1px } }
@media (width >= 1000px) { .row { gap: 1px } }
@media print { .row { gap: 1px } }`);
    expect(queriesFor(rules, 960)).toEqual([
      "@media (width > 640px)",
      "@media (width < 1000px)",
      "@media (max-width:640px)",
      "@media (width >= 1000px)",
    ]);
  });
  it("has one that the frame is not too wide for", () => {
    const rules = rulesIn("@media (max-width: 640px) { .card { gap: 1px } }");
    expect(queriesFor(rules, 713)).toEqual([
      "@media (width > 640px)",
      "@media (max-width: 720px)",
      "@media (max-width: 640px)",
      "@media (width > 720px)",
    ]);
    expect(queriesFor(rules, 640)).toEqual([
      "@media (max-width: 640px)",
      "@media (width > 640px)",
    ]);
  });
  it("starts from the width of the frame if there is none", () => {
    expect(queriesFor(rulesIn(".card { gap: 1px }"), 483)).toEqual([
      "@media (max-width: 490px)",
      "@media (width > 490px)",
    ]);
  });
  it("offers no more than the four widths that are close", () => {
    const css = [100, 200, 300, 400, 500, 600]
      .map((w) => `@media (min-width: ${w}px) { .a { gap: 1px } }`)
      .join("\n");
    const found = queriesFor(rulesIn(css), 580);
    expect(found).toHaveLength(8);
    expect(found).toContain("@media (width < 300px)");
    expect(found).not.toContain("@media (width < 200px)");
  });
  it("knows the same query in other words", () => {
    expect(keyOf("@media (width <= 640px)")).toBe(keyOf(narrow));
    expect(keyOf("@media (max-height: 1px)")).not.toBe(
      keyOf("@media (max-height: 2px)"),
    );
  });
});

describe("the rule that wins", () => {
  const rules = rulesIn(`.card { gap: 24px; padding: 4px; border: none }
@media (max-width: 640px) { .card { gap: 8px } }
@media (max-width: 800px) { .card { gap: 10px; padding-left: 1px; border-bottom: none } }
@media (width <= 640px) { .card { row-gap: 11px } }
.other { gap: 1px }
.card:hover { gap: 2px }
@container (min-width: 1px) { .card { gap: 3px } }`);
  const at = (line: number, depth = 1) =>
    rules.find((r) => r.line === line && r.depth === depth)!;
  const over = (
    line: number,
    name: string,
    width: number,
    classes = ["card"],
  ) =>
    winnerOver(rules, classes, at(line, line === 1 ? 0 : 1), name, width)?.line;
  it("is the last one that applies and says all of it", () => {
    expect(over(1, "gap", 480)).toBe(3);
    expect(over(2, "gap", 480)).toBe(3);
    expect(over(2, "row-gap", 480)).toBe(4);
    expect(over(3, "gap", 480)).toBeUndefined();
    expect(over(1, "gap", 960)).toBeUndefined();
    expect(over(1, "gap", 480, ["card", "other"])).toBe(5);
  });
  it("is none if only a side is said otherwise", () => {
    expect(over(1, "padding", 480)).toBeUndefined();
    expect(over(1, "border", 480)).toBeUndefined();
  });
  it("is one that is important, wherever it stands", () => {
    const rules = rulesIn(`.card { gap: 1px !important }
@media (max-width: 640px) { .card { gap: 8px } }`);
    expect(winnerOver(rules, ["card"], rules[2], "gap", 480)?.line).toBe(1);
    expect(winnerOver(rules, ["card"], rules[0], "gap", 480)).toBeUndefined();
  });
});
