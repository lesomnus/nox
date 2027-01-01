import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { StudioSetup } from "../../package/index.mjs";
import {
  componentExamplesOf,
  componentOf,
  exportOf,
  givePlace,
  giveProps,
  giveRoutes,
  hasShell,
  loadSetup,
  placeOf,
  setupOf,
  shellNow,
  showAlone,
} from "./setup";

const A = () => null;
const B = () => null;
const applySetup = (setup?: StudioSetup) =>
  loadSetup(async () => ({ default: setup }));
beforeEach(() => applySetup());

test("finds component examples by file and source name without changing the screen", async () => {
  await applySetup({
    componentExamples: {
      "a.tsx#A": { label: "First" },
      "a.tsx#B": { label: "Second" },
      "b.tsx#default": { label: "Anonymous" },
    },
  });
  expect(componentExamplesOf("a.tsx", "A")).toEqual({ label: "First" });
  expect(componentExamplesOf("a.tsx", "B")).toEqual({ label: "Second" });
  expect(componentExamplesOf("b.tsx", "A")).toBeUndefined();
  expect(componentExamplesOf("b.tsx", undefined)).toEqual({
    label: "Anonymous",
  });
  expect(setupOf("a.tsx")).toBeUndefined();
});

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

describe("the place in the app", () => {
  const file = "counts.tsx";
  const Row = () => null;
  const module = { Row, Count: A, Counts: B };
  beforeEach(() => {
    giveRoutes([
      { path: "/counts/:id", file, name: "Count" },
      { path: "/counts", file, name: "Counts" },
    ]);
    givePlace({});
  });
  afterEach(() => {
    giveRoutes([]);
    givePlace({});
  });

  test("is that of the component that the file shows anyway", () => {
    expect(componentOf(module, file)).toBe(B);
    expect(placeOf(file)).toEqual({
      path: "/counts",
      route: "/counts",
      params: {},
      shell: false,
    });
  });
  test("prefers a page to its parts", () => {
    expect(componentOf({ Aside: Row, Count: A }, "detail.tsx")).toBe(A);
    expect(placeOf("detail.tsx")).toMatchObject({
      path: "/counts/1",
      params: { id: "1" },
    });
  });
  test("decides about the component, if somebody chose it", () => {
    givePlace({ address: "/counts/c-7?as=Mina" });
    expect(componentOf(module, file)).toBe(A);
    expect(exportOf(file)).toBe("Count");
    expect(placeOf(file)).toMatchObject({
      path: "/counts/c-7?as=Mina",
      params: { id: "c-7" },
    });
  });
  test("can come from the setup", async () => {
    await applySetup({ screens: { [file]: { address: "/counts/c-1" } } });
    expect(componentOf(module, file)).toBe(A);
    expect(placeOf(file).params).toEqual({ id: "c-1" });
  });
  test("has the shell of the setup around it on demand", async () => {
    givePlace({ shell: true });
    expect(placeOf(file).shell).toBe(false);
    const Shell = () => null;
    await applySetup({ shell: Shell });
    expect(hasShell()).toBe(true);
    expect(shellNow()).toBe(Shell);
    givePlace({});
    expect(shellNow()).toBeUndefined();
    await applySetup({ shell: true });
    givePlace({ shell: true });
    // The wrapper draws it.
    expect(shellNow()).toBeUndefined();
    expect(placeOf(file).shell).toBe(true);
  });
});
