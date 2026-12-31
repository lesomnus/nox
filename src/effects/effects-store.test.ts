import { afterEach, beforeEach, expect, test, vi } from "vitest";

const root = { dataset: {} as Record<string, string> };
let context: unknown;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  root.dataset = {};
  vi.stubGlobal("document", {
    documentElement: root,
    createElement: () => ({ getContext: () => context }),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const drawnBy = (name: string) => ({
  RENDERER: 1,
  getExtension: (extension: string) =>
    extension === "WEBGL_debug_renderer_info"
      ? { UNMASKED_RENDERER_WEBGL: 2 }
      : { loseContext() {} },
  getParameter: (parameter: number) =>
    parameter === 2 ? name : "WebKit WebGL",
});

test.each([
  ["a graphics card", drawnBy("ANGLE (NVIDIA, NVIDIA GeForce)"), "full"],
  ["SwiftShader", drawnBy("ANGLE (Google, SwiftShader driver)"), "reduced"],
  ["Mesa in software", drawnBy("llvmpipe (LLVM 15.0.7, 256 bits)"), "reduced"],
  ["a caveat of the browser", null, "reduced"],
])("%s", async (_, gl, level) => {
  context = gl;
  const store = await import("./effects-store");
  store.detectEffects();
  expect(store.effectsLevel()).toBe("full");
  vi.runAllTimers();
  expect(store.effectsLevel()).toBe(level);
  expect(root.dataset.noxEffects).toBe(level === "full" ? undefined : level);
});

test("what the app asks for goes before what the browser says", async () => {
  context = null;
  const store = await import("./effects-store");
  const changed = vi.fn();
  store.subscribeEffects(changed);
  const release = store.requestEffects("full");
  store.detectEffects();
  vi.runAllTimers();
  expect(store.effectsLevel()).toBe("full");
  const inner = store.requestEffects("off");
  expect(root.dataset.noxEffects).toBe("off");
  inner();
  expect(root.dataset.noxEffects).toBeUndefined();
  expect(changed).toHaveBeenCalledTimes(2);
  release();
  store.detectEffects();
  vi.runAllTimers();
  expect(store.effectsLevel()).toBe("reduced");
});
