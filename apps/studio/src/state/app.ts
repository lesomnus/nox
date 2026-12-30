import { useSyncExternalStore } from "react";
import type { AppComponent, AppProject } from "../../vite/components";
import type { AppInfo } from "../../vite/app";
import { componentOfLayer, type Layer } from "../../../../tooling/catalog";
import { adoptCatalog } from "../../../../tooling/catalog/adopt";

// What the dev server knows about the app. It goes on to read while Studio is open.
let info: AppInfo = {
  project: { components: [], aliases: [] },
  tailwind: false,
  notices: [],
};
const listeners = new Set<() => void>();
let news = 0;
/** Changes with what is known about the app. Layers that were asked for before can say less. */
export const appNews = () => news;
export const moreNews = () => void news++;
export function setApp(next: AppInfo) {
  info = next;
  news++;
  if (next.catalog) adoptCatalog(next.catalog);
  for (const notify of listeners) notify();
}
export async function fetchApp(): Promise<AppInfo | undefined> {
  const answer = await fetch("/__nox/app");
  return answer.ok ? answer.json() : undefined;
}
export async function loadApp() {
  const now = await fetchApp();
  if (now) setApp(now);
}
export const appInfo = () => info;
/** Whether files of the app import Nox. In one that does not, Studio writes plain HTML. */
export const usesNox = () => !info.withoutNox;
/** For what has to follow when a component gets another property. */
export const useApp = () =>
  useSyncExternalStore((notify) => {
    listeners.add(notify);
    return () => void listeners.delete(notify);
  }, appInfo);
export const appProject = (): AppProject => info.project;

/** What Studio knows about a layer that is a component of the app. */
export const ownOf = (layer: Layer): AppComponent | undefined =>
  componentOfLayer(info.project, layer);
/** The component that a module of the app exports by a name. */
export const ownFrom = ({ module, name }: { module: string; name: string }) =>
  info.project.components.find(
    (c) => c.export === name && c.modules.includes(module),
  );
/** The component that an `insert` command names, by itself or as one of its presets. */
export const ownItem = (name: string): AppComponent | undefined =>
  info.project.components.find(
    (c) => c.id === name || c.presets?.some((p) => p.id === name),
  );
