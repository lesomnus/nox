import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flush, load, save } from "./persist";

beforeEach(() => {
  const items = new Map<string, string>();
  vi.stubGlobal("window", { setTimeout: () => 1 });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  });
});
afterEach(() => vi.unstubAllGlobals());

it("loads what was saved a moment ago, before it is written", () => {
  save("recent", { files: ["a.tsx"] });
  flush();
  save("recent", { files: ["b.tsx", "a.tsx"] });
  expect(load("recent")).toEqual({ files: ["b.tsx", "a.tsx"] });
  expect(load("pages")).toEqual({});
  flush();
  expect(load("recent")).toEqual({ files: ["b.tsx", "a.tsx"] });
});
