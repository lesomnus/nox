import type { Route } from "./place";

/** Comes with every version of a screen, right before the update that brings it to the frames. */
export const VERSION_EVENT = "nox:screen-version";
/**
 * With the path of a screen whose layers are others in the same version, because a component of
 * another file takes something else now.
 */
export const LAYERS_EVENT = "nox:screen-layers";
/** What the dev server says about a screen. */
export type ScreenNow = {
  path: string;
  revision: string;
  /** The style sheets it needs, as Vite names them, in the order of a page that loads anew. */
  styles: string[];
};
/** A style sheet as the dev server has it. */
export type StyleNow = { id: string; url: string; sum: string };
export const stylesNow = async (path: string): Promise<StyleNow[]> =>
  (
    await (
      await fetch(`/__nox/screen?sums&path=${encodeURIComponent(path)}`)
    ).json()
  ).sums;

export const screenNow = async (path: string): Promise<ScreenNow> =>
  (await fetch(`/__nox/screen?path=${encodeURIComponent(path)}`)).json();

/** Where the app shows a screen. */
export const routesOfScreen = (path: string): Promise<Route[]> =>
  fetch(`/__nox/screen?routes=${encodeURIComponent(path)}`)
    .then((answer) => answer.json())
    .catch(() => []);
/** Whether the app has a screen in the same document as its pages. */
export const isOfApp = (path: string): Promise<boolean> =>
  fetch(`/__nox/screen?app=${encodeURIComponent(path)}`)
    .then((answer) => answer.json())
    .catch(() => false);

/** Whether something of a screen may stay in the page after another one took its place. */
export const leavesTraces = async (path: string): Promise<boolean> => {
  const query = `left=${encodeURIComponent(path)}`;
  const answer = await fetch(`/__nox/screen?${query}`).catch(() => undefined);
  // Without an answer, a new page is the safe choice.
  return (await answer?.json().catch(() => undefined))?.traces !== false;
};

/**
 * Loads the screen again if it changed while it was loading, or else the page. Vite cannot send
 * that change, because the page was not connected yet, or the module did not listen.
 */
export async function keepFresh(
  /** Undefined if another screen was opened since. */
  rendered: () => { path: string; revision: string } | undefined,
  again = () => location.reload(),
) {
  // From here on Vite's messages arrive, so that no change falls between the check and them.
  await connected();
  const stale = async () => {
    const now = rendered();
    if (!now) return false;
    const answer = await screenNow(now.path).catch(() => undefined);
    // The dev server is away. Vite loads the page again once it is back.
    if (!answer || rendered()?.path !== now.path) return false;
    const { revision } = answer;
    return revision !== rendered()?.revision;
  };
  if (!(await stale())) return;
  // The change may just be on its way.
  await new Promise((resolve) => setTimeout(resolve, 1000));
  if (await stale()) again();
}

/** The dev server went away. Vite loads the page again once it is back, and takes nothing until then. */
let away = false;
import.meta.hot?.on("vite:ws:disconnect", () => void (away = true));

/** Waits until Vite answers over its own connection. Its client holds messages back until then. */
export const connected = () =>
  new Promise<void>((resolve) => {
    const { hot } = import.meta;
    if (!hot) return resolve();
    const answer = () => {
      clearTimeout(limit);
      hot.off(CONNECTED, answer);
      resolve();
    };
    const limit = setTimeout(answer, 5000);
    hot.on(CONNECTED, answer);
    if (!away) hot.send(CONNECTED);
  });
const CONNECTED = "nox:connected";
