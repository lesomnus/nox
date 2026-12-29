import { appNews } from "../state/app";
import { boot } from "./boot";
import { StudioClient } from "./client";
import { StudioError } from "./protocol";
import { EditSession } from "./session";
import { isAway, type Unopened } from "./unopened";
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
async function ask(body: object) {
  const news = appNews();
  const response = await fetch("/__nox/screens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => undefined);
  const answer = await response?.json().catch(() => undefined);
  if (!answer)
    throw new StudioError("unavailable", "The dev server does not answer.");
  if (!response?.ok) throw new StudioError(answer.code, answer.message);
  return { ...answer, news };
}
/** Asks the dev server to serve a file as a screen. Other windows stay where they are. */
export const openPath = (path: string): Promise<Opened> => ask({ path });

type First = Partial<Opened> & { news: number; problem?: Unopened };
/**
 * The screen that this window had, or else the one that somebody opened last, or else any other. It
 * has no `current` if the project has none, and fails only if there is no edit server.
 */
const firstScreen = (not: readonly string[], recent: readonly string[]) =>
  ask({
    path: sessionStorage.getItem(SHOWN) ?? undefined,
    instead: recent,
    not,
  }) as Promise<First>;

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

type Start = {
  label?: string;
  /** Files that this browser had open, for when the one of this window is gone. */
  recent?: readonly string[];
  /** Lets somebody choose a file, because there is none to start with. */
  choose?: (client: StudioClient, problem?: Unopened) => Promise<Opened>;
};
/**
 * Connects this page through the Vite dev server and opens the screen that it shows. A reload
 * continues the same session and the same screen. `problem` says why it is another one.
 */
export async function connectStudio({
  label = "Window 1",
  recent = [],
  choose,
}: Start = {}) {
  const not: string[] = [];
  let first = await firstScreen(not, recent);
  let { problem } = first;
  boot?.step("screen");
  if (first.current) follow(first as Opened);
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
  boot?.step("socket");
  for (;;) {
    let path = first.current;
    if (path === undefined) {
      if (!choose) throw new Error("This project has no screen.");
      const chosen = await choose(client, problem);
      follow(chosen);
      path = chosen.current;
      // Whoever chose a file has read what was wrong with the last one.
      problem = undefined;
    }
    try {
      const edit = await EditSession.open(client, path);
      boot?.step("document");
      return { client, edit, problem };
    } catch (e) {
      const { code = "failed", message } = e as StudioError;
      if (isAway(code)) throw e;
      // It went away just now, or the edit server cannot read it after all.
      problem ??= { path, code, message };
      not.push(path);
      first = await firstScreen(not, recent);
      if (first.current) follow(first as Opened);
    }
  }
}
function follow({ current: path, version }: Opened) {
  rememberScreen(path);
  followVersionsOf(path, version);
}
