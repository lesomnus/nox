import { expect, it } from "vitest";
import { inspectSheet, withRule } from "./sheet";
import { classesOfSheet } from "./sheet-names";

it.each([
  [".a {\n  color: red;\n  gap 4px;\n}\n", 3],
  [".a {\n  color: red;\n}\n}\n", 4],
  ["\n.a {\n  color: red;\n", 2],
  [".a {\n}\n/* open\n.b {\n}\n", 3],
  ['.a {\n  color: red;\n  background: url("a);\n}\n', 3],
])("tells the line of the syntax error in %j", (source, line) => {
  expect(inspectSheet(source, "a.module.css", "")).toMatchObject({
    broken: true,
    brokenLine: line,
  });
});
it("tells none without an error", () => {
  const { broken, brokenLine } = inspectSheet(".a { gap: 1px }", "a.css", "");
  expect([broken, brokenLine]).toEqual([false, undefined]);
});
it("finds the classes that a style sheet has rules for", () => {
  const css = `@import "./a.b";
/* .old {} */
.card, .card.is-on > i { background: url(x.png); content: ".no { "; }
@media (min-width: 1.5em) { .wide { &:hover .deep {} } }
.broken { gap 1px`;
  expect(classesOfSheet(css)).toEqual([
    ...["card", "is-on", "wide", "deep", "broken"],
  ]);
});
it.each([
  [".a {\n  gap: 1px;\n}\n\n\n", ".a {\n  gap: 1px;\n}\n\n.new {\n}\n"],
  [".a {\r\n}\r\n/* end */", ".a {\r\n}\r\n/* end */\r\n\r\n.new {\r\n}\r\n"],
  ["", ".new {\n}\n"],
  [".a {", undefined],
])("adds an empty rule to %j", (source, next) => {
  expect(withRule(source, "new")).toBe(next);
  expect(withRule(source, "md:p-8")).toBeUndefined();
});
