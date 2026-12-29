import type { Page } from "@playwright/test";

type Held = Window & { heldTimers: (() => void)[] };

/**
 * Keeps the timers of `delay` milliseconds waiting until `release`. The examples
 * use one as their request, and on a slow machine it would answer before the
 * test has looked at the pending state. Call this before the page opens.
 */
export async function holdTimers(page: Page, delay: number) {
  await page.addInitScript((delay) => {
    const held: (() => void)[] = [];
    (window as unknown as Held).heldTimers = held;
    const original = window.setTimeout.bind(window);
    window.setTimeout = ((
      handler: TimerHandler,
      ms?: number,
      ...args: unknown[]
    ) => {
      if (ms !== delay || typeof handler !== "function")
        return original(handler, ms, ...args);
      held.push(() => handler(...args));
      return 0;
    }) as typeof window.setTimeout;
  }, delay);
  return {
    /** Lets the waiting requests answer, and the page show it. */
    release: () =>
      page.evaluate(async () => {
        const waiting = (window as unknown as Held).heldTimers.splice(0);
        if (!waiting.length) throw new Error("No request is waiting.");
        for (const run of waiting) run();
        for (let frame = 0; frame < 2; frame++)
          await new Promise(requestAnimationFrame);
      }),
  };
}
