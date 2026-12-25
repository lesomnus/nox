import type { Model, WireModel } from "../../../../tooling/catalog";
import { modelOf } from "./models";

/** What Studio shows beside the canvas while a version of the screen is on it. */
export type ScreenVersion = { model: Model; source: string };
/** The same as the dev server sends it. */
export type SentVersion = { model: WireModel; source: string };
export const VERSION_EVENT = "nox:screen-version";
/** The dev server learned something about the app. */
export const APP_EVENT = "nox:app";

const LIMIT = 200;
let latest = "";
const known = new Map<string, ScreenVersion>();
const asked = new Map<string, Promise<ScreenVersion | undefined>>();
function remember({ model, source }: SentVersion) {
  const version: ScreenVersion = { model: modelOf(model, source), source };
  const { revision } = version.model;
  known.delete(revision);
  known.set(revision, version);
  latest = revision;
  if (known.size > LIMIT) known.delete(known.keys().next().value!);
  return version;
}
const listeners = new Set<() => void>();
import.meta.hot?.on(VERSION_EVENT, (version: SentVersion) => {
  remember(version);
  for (const notify of listeners) notify();
});
/** Calls the listener right before a frame may show another version. */
export function onVersion(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
/** Forgets what was sent, because the same versions have other layers now. */
export function forgetVersions() {
  known.clear();
  asked.clear();
}
/** The version that came last. It is a frame's next one, if that does not show it yet. */
export const latestVersion = () => latest;

/** The version if it was announced, which happens before any page can show it. */
export const knownVersion = (revision: string) => known.get(revision);

/** Asks the dev server for a version, or for the latest one. */
export function fetchVersion(revision?: string) {
  const query = revision ? `?revision=${encodeURIComponent(revision)}` : "";
  const running = asked.get(query);
  if (running) return running;
  const request = fetch(`/__nox/screen/version${query}`)
    .then((response) => (response.ok ? response.json() : undefined))
    .then((sent?: SentVersion) => {
      // An answer about an old version must not count as news.
      const before = latest;
      if (!sent) return;
      const version = remember(sent);
      if (revision && before) latest = before;
      return version;
    })
    .catch(() => undefined)
    .finally(() => asked.delete(query));
  asked.set(query, request);
  return request;
}
