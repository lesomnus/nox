/** What the dev server says about the open screen. */
export type ScreenNow = {
  path: string;
  revision: string;
  /** The style sheets it needs, as Vite names them, in the order of a page that loads anew. */
  styles: string[];
};
export const screenNow = async (): Promise<ScreenNow> =>
  (await fetch("/__nox/screen")).json();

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
  rendered: () => { path?: string; revision: string } | undefined,
  again = () => location.reload(),
) {
  // From here on Vite's messages arrive, so that no change falls between the check and them.
  await connected();
  const stale = async () => {
    const answer = await screenNow().catch(() => undefined);
    // The dev server is away. Vite loads the page again once it is back.
    if (!answer) return false;
    const { path, revision } = answer;
    const now = rendered();
    // Studio tells about another screen.
    if (!now || (now.path !== undefined && now.path !== path)) return false;
    return revision !== now.revision;
  };
  if (!(await stale())) return;
  // The change may just be on its way.
  await new Promise((resolve) => setTimeout(resolve, 1000));
  if (await stale()) again();
}

/** Waits until Vite answers over its own connection. Its client holds messages back until then. */
const connected = () =>
  new Promise<void>((resolve) => {
    const { hot } = import.meta;
    if (!hot) return resolve();
    hot.on(CONNECTED, () => resolve());
    hot.send(CONNECTED);
    setTimeout(resolve, 5000);
  });
const CONNECTED = "nox:connected";
