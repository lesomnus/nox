import { StudioClient } from "./client";
import { EditSession } from "./session";

const KEY = "nox-studio-session";

/**
 * Connects this page through the Vite dev server and opens the screen it was started with. A
 * reload continues the same session.
 */
export async function connectStudio({ label = "Studio" } = {}) {
  const response = await fetch("/__nox/screen");
  if (!response.ok) throw new Error(await response.text());
  const { path }: { path: string } = await response.json();
  const client = new StudioClient({
    url: "/__nox/server",
    label,
    store: {
      load: () => sessionStorage.getItem(KEY),
      save: (value) => sessionStorage.setItem(KEY, value),
    },
  });
  await client.connect();
  const edit = await EditSession.open(client, path);
  return { client, edit };
}
