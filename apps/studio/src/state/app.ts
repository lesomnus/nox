import { useSyncExternalStore } from "react";
import type { AppComponent, AppProject } from "../../vite/components";
import type { AppInfo } from "../../vite/app";
import type { Layer } from "../../../../tooling/catalog";
import { adoptCatalog } from "../../../../tooling/catalog/adopt";

// What the dev server knows about the app. It goes on to read while Studio is open.
let info: AppInfo = {
  project: { components: [], aliases: [] },
  tailwind: false,
  notices: [],
};
const listeners = new Set<() => void>();
export function setApp(next: AppInfo) {
  info = next;
  if (next.catalog) adoptCatalog(next.catalog);
  for (const notify of listeners) notify();
}
export async function loadApp() {
  const answer = await fetch("/__nox/app");
  if (answer.ok) setApp(await answer.json());
}
export const appInfo = () => info;
/** For what has to follow when a component gets another property. */
export const useApp = () =>
  useSyncExternalStore((notify) => {
    listeners.add(notify);
    return () => void listeners.delete(notify);
  }, appInfo);
export const appProject = (): AppProject => info.project;

/** What Studio knows about a layer that is a component of the app. */
export const ownOf = (layer: Layer): AppComponent | undefined =>
  layer.project === undefined
    ? undefined
    : info.project.components.find((c) => c.id === layer.project);
/** The component that an `insert` command names, by itself or as one of its presets. */
export const ownItem = (name: string): AppComponent | undefined =>
  info.project.components.find(
    (c) => c.id === name || c.presets?.some((p) => p.id === name),
  );
