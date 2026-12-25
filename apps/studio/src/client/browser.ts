import { StudioClient } from "./client";
import { EditSession } from "./session";

const KEY = "nox-studio-session";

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
 * Connects this page through the Vite dev server and opens the screen it was started with. A
 * reload continues the same session.
 */
export async function connectStudio({ label = "Window 1" } = {}) {
  const response = await fetch("/__nox/screen");
  if (!response.ok) throw new Error(await response.text());
  const { path }: { path: string } = await response.json();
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

/**
 * Reloads the page if the screen changed while the page was loading. Vite cannot send that
 * change, because the page was not connected yet.
 */
export async function keepFresh(rendered: () => string) {
  const stale = async () => {
    const response = await fetch("/__nox/screen");
    const { revision }: { revision: string } = await response.json();
    return revision !== rendered();
  };
  if (!(await stale())) return;
  // The change may just be on its way.
  await new Promise((resolve) => setTimeout(resolve, 1000));
  if (await stale()) location.reload();
}
