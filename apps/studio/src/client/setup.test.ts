import { beforeEach, expect, test, vi } from "vitest";
import type { StudioSetup } from "../../package/index.mjs";
import { componentOf, giveProps, loadSetup, setupOf, showAlone } from "./setup";

const A = () => null;
const B = () => null;
const applySetup = (setup?: StudioSetup) =>
  loadSetup(async () => ({ default: setup }));
beforeEach(() => applySetup());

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

test("shows the export that the setup names, for that file only", async () => {
  await applySetup({ screens: { "a.tsx": { export: "A" } } });
  expect(componentOf({ default: B, A }, "a.tsx")).toBe(A);
  expect(componentOf({ default: B, A }, "b.tsx")).toBe(B);
});

test("says why nothing can be shown", async () => {
  expect(componentOf({ useThing: () => 0 }, "a.tsx")).toMatch(/no component/);
  await applySetup({ screens: { "a.tsx": { export: "Gone" } } });
  expect(componentOf({ default: B }, "a.tsx")).toMatch(/Gone/);
});

test("a setup that throws is the reason instead of a missing provider", async () => {
  await loadSetup(async () => {
    throw new Error("No session");
  });
  expect(componentOf({ default: A }, "a.tsx")).toMatch(/No session/);
});

test("shows a component by itself, without what the setup says about the screen", async () => {
  await applySetup({
    screens: { "a.tsx": { export: "A", props: { open: true } } },
  });
  vi.stubGlobal("__noxScreen", { parts: { Row: B } });
  showAlone("Row");
  try {
    expect(componentOf({ default: A, A }, "a.tsx")).toBe(B);
    expect(setupOf("a.tsx")).toBeUndefined();
    giveProps({ title: "One" });
    expect(setupOf("a.tsx")).toEqual({ props: { title: "One" } });
    showAlone("Gone");
    expect(componentOf({ default: A }, "a.tsx")).toMatch(/Gone is not in/);
  } finally {
    showAlone(undefined);
    giveProps(undefined);
    vi.unstubAllGlobals();
  }
  expect(setupOf("a.tsx")?.export).toBe("A");
});
