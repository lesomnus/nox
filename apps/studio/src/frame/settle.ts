// Tells when the page shows everything that is on its way to it: the modules that Vite sent, what
// React makes of them, and what scripts compute from the size of the page, such as `below` of Nox.
// A picture that is taken before that is one of a screen that nobody will ever see.
import { connected } from "../client/fresh";

/** Updates that the page still loads, and how many came so far. */
let loading = 0;
let count = 0;
/** Modules ran that React has not rendered yet. */
let due = false;
import.meta.hot?.on("vite:beforeUpdate", () => {
  loading++;
  count++;
});
import.meta.hot?.on("vite:afterUpdate", () => {
  loading--;
  due = true;
});
let performed = 0;
window.__registerBeforePerformReactRefresh?.(() => {
  due = false;
  performed++;
});

/** The next frame, or soon if the page is hidden and has no frames. */
const frame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
    setTimeout(resolve, 100);
  });
/** Waits until something is true, but not for longer than that. */
async function until(true_: () => boolean, ms: number) {
  const limit = performance.now() + ms;
  while (!true_() && performance.now() < limit) await frame();
  return true_();
}

const nothing = () => null;
/** React renders new modules a moment after they ran, all at once. This asks for it and waits. */
async function refreshed() {
  if (!due || !window.__registerBeforePerformReactRefresh) return;
  const before = performed;
  // @ts-expect-error The React plugin serves it, and only while developing.
  const runtime = await import("/@react-refresh");
  const same = { default: nothing };
  runtime.validateRefreshBoundaryAndEnqueueUpdate("picture", same, same);
  await until(() => performed > before, 1000);
}

const LOAD_MS = 5000;
/** What never rests, such as a clock that a script draws, is taken as it is after this long. */
const REST_MS = 1500;

/** Waits for two frames in a row in which nothing changed. */
async function rested(restless: () => boolean) {
  let calm = 0;
  const again = () => void (calm = 0);
  const changes = new MutationObserver(again);
  changes.observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  });
  const sizes = new ResizeObserver(again);
  sizes.observe(document.body);
  for (const node of document.querySelectorAll("[data-nox-node]"))
    sizes.observe(node);
  addEventListener("resize", again);
  await until(() => {
    if (calm === 2) return true;
    if (restless()) calm = 0;
    else calm++;
    return false;
  }, REST_MS);
  removeEventListener("resize", again);
  changes.disconnect();
  sizes.disconnect();
}
const isLoading = () =>
  document.fonts.status === "loading" ||
  [...document.images].some((i) => !i.complete && i.loading !== "lazy");

/**
 * Waits until the page is as wide as that and rests, with every version that Vite sent before.
 * `moves` tells whether something is on its way to another place.
 */
export async function settle(width: number, moves: () => boolean) {
  for (let turn = 0; turn < 5; turn++) {
    const before = count;
    // Vite answers after everything that it had to say.
    await connected();
    await until(() => !loading, LOAD_MS);
    await refreshed();
    // A module that cannot be replaced asks for the ones that import it.
    if (count === before) break;
  }
  if (!(await until(() => Math.abs(innerWidth - width) <= 1, LOAD_MS)))
    throw new Error(`The screen did not get ${width} pixels wide.`);
  await rested(() => isLoading() || moves());
}
