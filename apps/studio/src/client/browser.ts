import { appNews } from "../state/app";
import { boot } from "./boot";
import { StudioClient } from "./client";
import { EditSession } from "./session";
import { followVersionsOf, type SentVersion } from "./version";

const KEY = "nox-studio-session";
/** The screen this window shows. A reload and a restart of the dev server continue with it. */
const SHOWN = "nox-studio-screen";
export const rememberScreen = (path: string) =>
  sessionStorage.setItem(SHOWN, path);

/** What `/__nox/screens` answers when it opened one. */
export type Opened = {
  current: string;
  version?: SentVersion;
  /** `appNews` from when it was asked. */
  news: number;
};
/** Asks the dev server to serve a file as a screen. Other windows stay where they are. */
export async function openPath(path: string): Promise<Opened> {
  const news = appNews();
  const response = await fetch("/__nox/screens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path }),
  });
  if (!response.ok) throw new Error(await response.text());
  return { ...(await response.json()), news };
}

/** The screen that this window had, or else the one that somebody opened last. */
async function firstScreen(): Promise<Opened> {
  const last = sessionStorage.getItem(SHOWN);
  // The file can be gone.
  const own = last && (await openPath(last).catch(() => undefined));
  if (own) return own;
  const response = await fetch("/__nox/screens");
  if (!response.ok) throw new Error(await response.text());
  return openPath((await response.json()).current);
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
 * continues the same session and the same screen.
 */
export async function connectStudio({ label = "Window 1" } = {}) {
  const { current: path, version } = await firstScreen();
  rememberScreen(path);
  followVersionsOf(path, version);
  const known = sessionStorage.getItem(KEY);
  if (known && !(await claim(known.split(" ")[0])))
    sessionStorage.removeItem(KEY);
  const client = new StudioClient({
    url: "/__nox/server",
    label,
    leaves: () => !!boot?.leaves(),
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
