import { expect, it, vi } from "vitest";
import { addressOf, followScreen, settleScreen } from "./screen";

it("stays on the newest version when it is measured before the next frame", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", {});
  vi.stubGlobal("requestAnimationFrame", (draw: () => void) =>
    setTimeout(draw, 16),
  );
  try {
    let refresh = () => {};
    window.__registerBeforePerformReactRefresh = (hook) =>
      void (refresh = () => void hook());
    const run = (revision: string, count: number) => {
      globalThis.__noxScreen = {
        model: { version: 2, revision, layers: [], file: "page.tsx" },
        source: "",
        count,
        url: "http://localhost/page.tsx",
      };
    };
    run("old", 1);
    const shown: string[] = [];
    followScreen(
      {
        getState: () => ({
          model: { revision: "", layers: [], file: "" },
          source: "",
          revision: "",
        }),
        renderSucceeded: () => {},
        renderFailed: () => {},
      },
      { default: () => null },
      ({ model }) => shown.push(model.revision),
    );
    // A style sheet and the screen that uses it are saved one right after the other.
    run("old", 2);
    refresh();
    await vi.advanceTimersByTimeAsync(1);
    run("new", 3);
    refresh();
    await vi.advanceTimersByTimeAsync(0);
    settleScreen();
    expect(shown.at(-1)).toBe("new");
    vi.advanceTimersByTime(1000);
    expect(shown.at(-1)).toBe("new");
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    globalThis.__noxScreen = undefined;
  }
});

it("calls a module what Vite calls it in an update, however it was loaded", () => {
  const at = "http://screen.localhost:6010/apps/a%20b.tsx";
  for (const query of [
    "?nox-screen",
    "?import&nox-screen&t=17",
    "?nox-screen&t=17",
    "?t=17&nox-screen",
  ])
    expect(addressOf(at + query)).toBe("/apps/a b.tsx?nox-screen");
  for (const query of ["", "?t=17", "?import&t=17"])
    expect(addressOf(at + query)).toBe("/apps/a b.tsx");
});
