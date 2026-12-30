import type { ComponentType } from "react";
import type { Model, WireModel } from "../../../../tooling/catalog";
import { modelOf } from "./models";
import { componentOf, type ScreenModule } from "./setup";
import type { EditState } from "./session";

/** One version of the screen, with the layers its `data-nox-node` attributes refer to. */
export type RunningScreen = {
  component: ComponentType;
  model: Model;
  source: string;
  /** Whether a later version could not be loaded, so that this one says nothing about it. */
  outdated?: () => boolean;
};
/**
 * Who follows the screen. An `EditSession` is one. A page that must not have a session passes on
 * what it is told.
 */
export type ScreenHost = {
  getState(): Pick<EditState, "model" | "source" | "revision">;
  renderSucceeded(revision: string): void;
  renderFailed(revision: string, error: unknown): void;
  /** Keeps React from rendering a version that nobody wants to see, until another one is there. */
  hold?(): Promise<void> | undefined;
};
type Evaluated = {
  model: WireModel;
  source: string;
  /** Its top-level components by their names in the file, also those that it does not export. */
  parts?: ScreenModule;
  /** How often the module ran, which also happens after a change in one of its imports. */
  count: number;
  url: string;
};
declare global {
  // Set by the screen module. A second export would keep React from preserving its state.
  var __noxScreen: Evaluated | undefined;
  /** The path of the only screen that may set it, if there can be several. */
  var __noxOpen: string | undefined;
  interface Window {
    __registerBeforePerformReactRefresh?: (
      hook: () => void | Promise<void>,
    ) => void;
  }
}
/** What the module that ran last contains. It may not be on the screen yet. */
export const evaluated = () => globalThis.__noxScreen;

let expanded: { from: Evaluated; model: Model } | undefined;
/** The model of `evaluated` with everything the catalog says. */
export function evaluatedModel(from = evaluated()): Model | undefined {
  if (!from) return;
  if (expanded?.from !== from)
    expanded = { from, model: modelOf(from.model, from.source) };
  return expanded.model;
}

/** What Vite calls a module: its address without what Vite itself adds to requests. */
export function addressOf(url: string) {
  const { pathname, search } = new URL(url);
  const own = search
    .slice(1)
    .split("&")
    .filter((part) => part && !/^(import|t=\d+)$/.test(part));
  return decodeURI(pathname) + (own.length ? `?${own.join("&")}` : "");
}

const nothing = () => null;
export type { ScreenModule };

let arriving: (() => void) | undefined;
/**
 * Finishes showing a version that React has rendered, instead of in the next frame. Call it
 * before measuring the screen, because edits on top of that version are not drawn until then.
 */
export const settleScreen = () => arriving?.();

export type Follower = {
  /**
   * Loads a version again that could not be loaded. Returns whether that worked, or a later version
   * came meanwhile.
   */
  retry(): Promise<boolean>;
  /** For `import.meta.hot.accept("@screen", …)`, when the state cannot be kept. */
  replace(module: unknown): void;
  /** Ignores the files until the next `open`, because another screen is loading. */
  pause(): void;
  /** Follows another screen from here on, or tells why it could not be loaded. */
  open(module: ScreenModule | undefined, reason?: unknown): void;
  /** Loads the version that the dev server has now, if its update did not arrive. */
  again(): void;
};

/**
 * Follows the screen module. React replaces its component in place and keeps the state, and then
 * `show` gets the model of the version that is on the screen. `leave` comes right before React
 * renders the new version.
 */
export function followScreen(
  edit: ScreenHost,
  first: ScreenModule | undefined,
  show: (screen: RunningScreen) => void,
  leave: () => void = () => {},
  /** Why there is no `first`. */
  reason?: unknown,
): Follower {
  // Vite looks for this exact text.
  const hot = import.meta.hot;
  const of = (module: ScreenModule | undefined): ComponentType => {
    if (!module) return nothing;
    const { file } = evaluated()?.model ?? edit.getState().model;
    const found = componentOf(module, file);
    if (typeof found !== "string") return found;
    return () => {
      throw new Error(found);
    };
  };
  let component = of(first);
  /**
   * What `component` is from the next refresh on. React does not know it as the same one before, so
   * showing it earlier, at the end of the refresh before, would start its state again.
   */
  let coming: ComponentType | undefined;
  // How often the module should have run. Several updates can be on their way at once.
  let runs = evaluated()?.count ?? 0;
  // The latest run React has rendered.
  let drawn = runs;
  let paused = false;
  /** Counts the modules that take the place of another. Only the last one is shown. */
  let replacing = 0;
  /** The latest run when a version could not be loaded. A run after it is one that could. */
  let failedAfter = -1;
  /**
   * Counts what was shown and what React began to render. Two versions can come in one frame, and
   * the first must not be shown once the second is.
   */
  let turns = 0;
  const present = (now = evaluated()) => {
    const run = now?.count ?? 0;
    turns++;
    show({
      component,
      model: evaluatedModel(now) ?? edit.getState().model,
      source: now?.source ?? edit.getState().source,
      // It is shown a moment after it ran, and the next one can have failed by then.
      outdated: () => run <= failedAfter,
    });
  };
  const threw = (error: unknown) => {
    failedAfter = evaluated()?.count ?? 0;
    edit.renderFailed(
      edit.getState().revision,
      error ?? "The module could not be loaded.",
    );
  };
  const open = (module: ScreenModule | undefined, reason?: unknown) => {
    paused = false;
    first = module;
    component = of(module);
    coming = undefined;
    drawn = runs = evaluated()?.count ?? 0;
    failedAfter = -1;
    present();
    if (!module) threw(reason);
  };
  open(first, reason);

  const refreshing = () => {
    if (paused) return;
    const now = evaluated();
    drawn = now?.count ?? drawn;
    component = coming ?? component;
    coming = undefined;
    leave();
    // React renders synchronously after this returns. A hidden page gets no animation frames.
    const turn = ++turns;
    const finish = () => {
      if (turn !== turns) return;
      turns++;
      if (arriving === finish) arriving = undefined;
      if (!paused && evaluated()?.model.file === now?.model.file) present(now);
    };
    // Not before React had its turn.
    queueMicrotask(() => {
      if (turn === turns) arriving = finish;
    });
    requestAnimationFrame(finish);
    setTimeout(finish, 50);
  };
  // React waits for a promise, and then renders whatever ran last.
  window.__registerBeforePerformReactRefresh?.(() => {
    const held = paused ? undefined : edit.hold?.();
    return held ? held.then(refreshing) : refreshing();
  });
  // The screen module subscribes to its next version a moment after it ran, so drafts that follow
  // each other closely get lost, and so does the version after one that threw.
  const refresh = async () => {
    // Written out, or Vite adds a query and the browser runs a second copy that knows nothing.
    // @ts-expect-error The React plugin serves it, and only while developing.
    const runtime = await import("/@react-refresh");
    const now = evaluated()!;
    const module: ScreenModule = await runtime.__hmr_import(now.url);
    if (paused || evaluated()?.model.file !== now.model.file) return;
    // React matches components by name, so one with another name has to be shown in its place.
    if (now === evaluated()) coming = of(module);
    const next = coming ?? component;
    // Rendering a large screen twice would be noticeable.
    if (drawn >= now.count && next === component)
      return void (coming = undefined);
    const same = { default: next };
    runtime.validateRefreshBoundaryAndEnqueueUpdate("screen", same, same);
  };
  /** Counts what tries to load a version. An older try that fails late says nothing any more. */
  let tries = 0;
  // Vite drops an update that comes before the module has subscribed, such as a save right after
  // the page opened. A module that threw throws again here.
  const catchUp = async (update: {
    acceptedPath: string;
    timestamp: number;
  }) => {
    const [path, query] = update.acceptedPath.split("?");
    const version = `t=${update.timestamp}${query ? `&${query}` : ""}`;
    const own = ++tries;
    try {
      await import(/* @vite-ignore */ `${path}?${version}`);
    } catch (e) {
      if (own !== tries) return true;
      if (!paused) threw(e);
      return false;
    }
    const now = evaluated();
    if (paused || !now || now.count <= runs) return true;
    runs = now.count;
    void refresh();
    return true;
  };
  hot?.on("vite:afterUpdate", ({ updates }) => {
    if (paused) return;
    const now = evaluated();
    const path = now && addressOf(now.url);
    const own = updates.find((u) => decodeURI(u.acceptedPath) === path);
    if (path && !own) return;
    // Vite cannot update a module that never ran.
    if (!first) return location.reload();
    if (now && now.count > runs) {
      tries++;
      runs++;
      void refresh();
    } else void catchUp(own ?? updates.at(-1)!);
  });
  return {
    async retry() {
      const now = evaluated();
      if (!first || !now) return false;
      const acceptedPath = encodeURI(addressOf(now.url));
      return catchUp({ acceptedPath, timestamp: Date.now() });
    },
    replace(module) {
      if (!module || paused) return;
      const own = ++replacing;
      const put = () => {
        if (paused || own !== replacing) return;
        leave();
        component = of(module as ScreenModule);
        coming = undefined;
        present();
      };
      // As React does with a version that nobody wants to see.
      const held = edit.hold?.();
      if (held) void held.then(put);
      else put();
    },
    pause() {
      paused = true;
      replacing++;
    },
    open,
    again() {
      const now = evaluated();
      if (paused || !now) return;
      const acceptedPath = encodeURI(addressOf(now.url));
      void catchUp({ acceptedPath, timestamp: Date.now() });
    },
  };
}
