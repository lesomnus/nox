import type { Model, WireModel } from "../../../../tooling/catalog";
import { hot } from "./hot";
import { modelOf } from "./models";

/** What Studio shows beside the canvas while a version of the screen is on it. */
export type ScreenVersion = { model: Model; source: string };
/** The same as the dev server sends it. */
export type SentVersion = { model: WireModel; source: string };
export const VERSION_EVENT = "nox:screen-version";
/** The dev server learned something about the app. */
export const APP_EVENT = "nox:app";

const LIMIT = 200;
/** The screen that all of this is about. Two files with the same text have the same revision. */
let file: string | undefined;
let latest = "";
const known = new Map<string, ScreenVersion>();
const asked = new Map<string, Promise<ScreenVersion | undefined>>();
function remember({ model, source }: SentVersion) {
  const version: ScreenVersion = { model: modelOf(model, source), source };
  file ??= model.file;
  const { revision } = version.model;
  known.delete(revision);
  known.set(revision, version);
  latest = revision;
  if (known.size > LIMIT) known.delete(known.keys().next().value!);
  return version;
}
const listeners = new Set<() => void>();
hot?.on(VERSION_EVENT, (version: SentVersion) => {
  if (file !== undefined && version.model.file !== file) return;
  remember(version);
  for (const notify of listeners) notify();
});
/** Calls the listener right before a frame may show another version. */
export function onVersion(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
/** Changes when answers that are still on their way no longer count. */
let era = 0;
/** Forgets what was sent, because the same versions have other layers now. */
export function forgetVersions() {
  era++;
  known.clear();
  asked.clear();
}
/** Goes on with the versions of another screen. */
export function followVersionsOf(path: string, first?: SentVersion) {
  forgetVersions();
  file = path;
  latest = "";
  return first?.model.file === path ? remember(first) : undefined;
}
/** The version that came last. It is a frame's next one, if that does not show it yet. */
export const latestVersion = () => latest;

/** The version if it was announced, which happens before any page can show it. */
export const knownVersion = (revision: string) => known.get(revision);

/** Asks the dev server for a version of the screen, or for the latest one. */
export function fetchVersion(
  revision?: string,
): Promise<ScreenVersion | undefined> {
  const query = new URLSearchParams({
    ...(file !== undefined && { path: file }),
    ...(revision && { revision }),
  }).toString();
  const running = asked.get(query);
  if (running) return running;
  const [asking, about] = [era, file];
  const request: Promise<ScreenVersion | undefined> = fetch(
    `/__nox/screen/version?${query}`,
  )
    .then((response) => (response.ok ? response.json() : undefined))
    .then((sent?: SentVersion | null) => {
      if (era !== asking)
        return file === about ? fetchVersion(revision) : undefined;
      // An answer about an old version must not count as news.
      const before = latest;
      if (!sent || (file !== undefined && sent.model.file !== file)) return;
      const version = remember(sent);
      if (revision && before) latest = before;
      return version;
    })
    .catch(() => undefined)
    .finally(() => {
      if (asked.get(query) === request) asked.delete(query);
    });
  asked.set(query, request);
  return request;
}
