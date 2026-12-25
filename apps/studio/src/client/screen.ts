import type { ComponentType } from "react";
import type { Model } from "../../../../tooling/catalog";
import type { EditSession } from "./session";

/** One version of the screen, with the layers its `data-nox-node` attributes refer to. */
export type RunningScreen = {
  component: ComponentType;
  model: Model;
  source: string;
};
type Evaluated = {
  model: Model;
  source: string;
  /** How often the module ran, which also happens after a change in one of its imports. */
  count: number;
  url: string;
};
declare global {
  // Set by the screen module. A second export would keep React from preserving its state.
  var __noxScreen: Evaluated | undefined;
  interface Window {
    __registerBeforePerformReactRefresh?: (hook: () => void) => void;
  }
}
/** What the module that ran last contains. It may not be on the screen yet. */
export const evaluated = () => globalThis.__noxScreen;

const Missing = () => {
  throw new Error("This file has no default export to show.");
};
const nothing = () => null;
export type ScreenModule = { default?: ComponentType };

export type Follower = {
  /** For `import.meta.hot.accept("@screen", …)`, when the state cannot be kept. */
  replace(module: unknown): void;
};

/**
 * Follows the screen module. React replaces its component in place and keeps the state, and then
 * `show` gets the model of the version that is on the screen. `leave` comes right before React
 * renders the new version.
 */
export function followScreen(
  edit: EditSession,
  first: ScreenModule | undefined,
  show: (screen: RunningScreen) => void,
  leave: () => void = () => {},
): Follower {
  // Vite looks for this exact text.
  const hot = import.meta.hot;
  const of = (module: ScreenModule | undefined) =>
    module ? (module.default ?? Missing) : nothing;
  let component = of(first);
  // How often the module should have run. Several updates can be on their way at once.
  let runs = evaluated()?.count ?? 0;
  const present = (now = evaluated()) =>
    show({
      component,
      model: now?.model ?? edit.getState().model,
      source: now?.source ?? edit.getState().source,
    });
  const threw = () =>
    edit.renderFailed(edit.getState().revision, "The module threw.");
  present();
  if (!first) threw();

  window.__registerBeforePerformReactRefresh?.(() => {
    const now = evaluated();
    leave();
    // React renders synchronously after this returns. A hidden page gets no animation frames.
    let done = false;
    const finish = () => {
      if (!done) present(now);
      done = true;
    };
    requestAnimationFrame(finish);
    setTimeout(finish, 50);
  });
  // The screen module subscribes to its next version a moment after it ran, so drafts that follow
  // each other closely get lost, and so does the version after one that threw. Asking twice for
  // the same refresh is harmless.
  const refresh = async () => {
    // Written out, or Vite adds a query and the browser runs a second copy that knows nothing.
    // @ts-expect-error The React plugin serves it, and only while developing.
    const runtime = await import("/@react-refresh");
    const now = evaluated()!;
    const module: ScreenModule = await runtime.__hmr_import(now.url);
    // React matches components by name, so one with another name has to be shown in its place.
    if (now === evaluated()) component = of(module);
    const same = { default: component };
    runtime.validateRefreshBoundaryAndEnqueueUpdate("screen", same, same);
  };
  hot?.on("vite:afterUpdate", async ({ updates }) => {
    const now = evaluated();
    const path = now && decodeURI(new URL(now.url).pathname);
    const update = updates.find((u) => decodeURI(u.acceptedPath) === path);
    if (path && !update) return;
    // Vite cannot update a module that never ran.
    if (!first) return location.reload();
    // Vite skips an update that comes before the module subscribed. This runs it then, and gives
    // the same error again if it threw.
    if (update && now && now.count <= runs)
      await import(
        /* @vite-ignore */ `${update.acceptedPath}?t=${update.timestamp}`
      ).catch(() => {});
    if ((evaluated()?.count ?? 0) > runs) {
      runs++;
      void refresh();
    } else threw();
  });
  return {
    replace(module) {
      if (!module) return;
      leave();
      component = of(module as ScreenModule);
      present();
    },
  };
}
