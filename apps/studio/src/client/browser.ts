import { StudioClient } from "./client";
import { EditSession } from "./session";

const KEY = "nox-studio-session";
/** The screen this window showed last, and the run of the dev server that it was. */
const SHOWN = "nox-studio-screen";

/** What `/__nox/screen` answers here. */
type Served = {
  path: string;
  /** Another one after every start of the dev server. */
  run: string;
  /** Nobody has opened another screen in this run. */
  initial: boolean;
};
let served = "";
/** Keeps which screen this window shows, for `screenToOpen` after a restart. */
export function rememberScreen(path: string) {
  sessionStorage.setItem(SHOWN, `${served}\n${path}`);
  return path;
}

/**
 * The screen to open. A dev server that was started again shows the first one, so a window that
 * was open meanwhile asks for the one it had.
 */
async function screenToOpen(): Promise<string> {
  const response = await fetch("/__nox/screen");
  if (!response.ok) throw new Error(await response.text());
  const { path, run, initial }: Served = await response.json();
  const last = sessionStorage.getItem(SHOWN)?.split("\n");
  served = run;
  if (!last || last[0] === run || last[1] === path || !initial)
    return rememberScreen(path);
  // Whatever comes of it, do not ask again after another reload.
  rememberScreen(last[1]);
  const answer = await fetch("/__nox/screens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: last[1], again: true }),
  }).catch(() => undefined);
  // The file can be gone.
  if (!answer?.ok) return rememberScreen(path);
  const { current }: { current: string } = await answer.json();
  return rememberScreen(current);
}

/**
 * A duplicated tab starts with a copy of the session key, but it is another window. Whoever has
 * the lock keeps the session. A page that is reloaded gives it back before the next one asks.
 */
function claim(session: string) {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    const signal = AbortSignal.timeout(1000);
    navigator.locks
      .request(`nox-studio:${session}`, { signal }, () => {
        resolve(true);
        // Until the page is gone.
        return new Promise(() => {});
      })
      .catch(() => resolve(false));
  });
}

/**
 * Connects this page through the Vite dev server and opens the screen that it shows. A reload
 * continues the same session, and a restart of the server the same screen.
 */
export async function connectStudio({ label = "Window 1" } = {}) {
  const path = await screenToOpen();
  const known = sessionStorage.getItem(KEY);
  if (known && !(await claim(known.split(" ")[0])))
    sessionStorage.removeItem(KEY);
  const client = new StudioClient({
    url: "/__nox/server",
    label,
    store: {
      load: () => sessionStorage.getItem(KEY),
      save: (value) => {
        sessionStorage.setItem(KEY, value);
        void claim(value.split(" ")[0]);
      },
    },
  });
  await client.connect();
  const edit = await EditSession.open(client, path);
  return { client, edit };
}
