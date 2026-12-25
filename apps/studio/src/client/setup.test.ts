import { beforeEach, expect, test } from "vitest";
import { applySetup, componentOf } from "./setup";

const A = () => null;
const B = () => null;
beforeEach(() => applySetup(undefined));

test("prefers the default export", () => {
  expect(componentOf({ A, default: B }, "a.tsx")).toBe(B);
});

test("finds the first component among named exports", () => {
  const module = { limit: 3, useThing: () => 0, Kinds: { a: 1 }, B, A };
  expect(componentOf(module, "list.tsx")).toBe(B);
});

test("prefers the component that the file is named after", () => {
  const module = { Badge: A, DetailTitle: B };
  expect(componentOf(module, "pages/detail-title.tsx")).toBe(B);
});

test("shows the export that the setup names, for that file only", () => {
  applySetup({ screens: { "a.tsx": { export: "A" } } });
  expect(componentOf({ default: B, A }, "a.tsx")).toBe(A);
  expect(componentOf({ default: B, A }, "b.tsx")).toBe(B);
});

test("says why nothing can be shown", () => {
  expect(componentOf({ useThing: () => 0 }, "a.tsx")).toMatch(/no component/);
  applySetup({ screens: { "a.tsx": { export: "Gone" } } });
  expect(componentOf({ default: B }, "a.tsx")).toMatch(/Gone/);
});
