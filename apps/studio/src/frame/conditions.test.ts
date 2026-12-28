import { expect, it } from "vitest";
import {
  conditionsOf,
  isImpossible,
  isNever,
  splitList,
  withoutStates,
} from "./conditions";

const from = (width: number) => ({ is: "width", than: ">=", width });

it("reads the widths of queries, however they are written", () => {
  expect(conditionsOf("(width >= 48rem)")).toEqual([from(768)]);
  expect(conditionsOf("(min-width: 768px)")).toEqual([from(768)]);
  expect(conditionsOf("(48rem <= width < 64rem)")).toEqual([
    from(768),
    { is: "width", than: "<", width: 1024 },
  ]);
  expect(conditionsOf("screen and (max-width: 767px)")).toEqual([
    { is: "width", than: "<=", width: 767 },
  ]);
  expect(conditionsOf("(min-width: 400px)", "container")).toEqual([
    { ...from(400), of: "container" },
  ]);
});

it("leaves out what is no news, and keeps the text of what it does not know", () => {
  expect(conditionsOf("(hover: hover)")).toEqual([]);
  expect(conditionsOf("(prefers-color-scheme: dark)")).toEqual([
    { is: "theme", name: "dark" },
  ]);
  for (const text of ["(orientation: landscape)", "screen, print"])
    expect(conditionsOf(text)).toEqual([{ is: "query", text }]);
});

it("knows what no page can match", () => {
  expect(["not all", "NOT  ALL, not all"].every(isNever)).toBe(true);
  for (const query of [
    "",
    "all",
    "not all and (width < 9px)",
    "not all, print",
  ])
    expect(isNever(query)).toBe(false);
  const impossible = (query: string, of?: "container") =>
    isImpossible(conditionsOf(query, of));
  expect(impossible("(min-width: 800px) and (max-width: 600px)")).toBe(true);
  expect(impossible("(width >= 600px) and (width < 600px)")).toBe(true);
  expect(impossible("(width >= 600px) and (width <= 600px)")).toBe(false);
  expect(impossible("(600px <= width < 800px)")).toBe(false);
  // Those can be two containers.
  const both = "(min-width: 800px) and (max-width: 600px)";
  expect(impossible(both, "container")).toBe(false);
});

it("takes the states and the theme out of a selector", () => {
  expect(withoutStates(".hover\\:p-4:hover")).toEqual({
    test: ".hover\\:p-4:where(*)",
    when: [{ is: "state", name: "hover" }],
  });
  expect(withoutStates(".a:not(:disabled)").when).toEqual([
    { is: "state", name: "disabled", not: true },
  ]);
  expect(withoutStates('[data-theme="dark"] .card')).toEqual({
    test: ":where(*) .card",
    when: [{ is: "theme", name: "dark" }],
  });
  // A class of the element itself, and one that only begins like that.
  for (const selector of [
    ".card.dark",
    ".dark\\:p-8",
    ".dark-blue",
    ".a::before",
  ])
    expect(withoutStates(selector)).toEqual({ test: selector, when: [] });
});

it("splits a list without its brackets", () => {
  expect(splitList(".a, :is(.b, .c) .d,.e\\,f")).toEqual([
    ".a",
    ":is(.b, .c) .d",
    ".e\\,f",
  ]);
});
