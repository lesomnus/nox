import type { AppComponent, AppProject } from "../../vite/components";
import type { AppInfo } from "../../vite/app";
import type { Layer } from "../../../../tooling/catalog";
import { adoptCatalog } from "../../../../tooling/catalog/adopt";

// What Studio learned about the app when it started. It stays the same until the next start.
let info: AppInfo = {
  project: { components: [], aliases: [] },
  tailwind: false,
  notices: [],
};
export function setApp(next: AppInfo) {
  info = next;
  if (next.catalog) adoptCatalog(next.catalog);
}
export async function loadApp() {
  const answer = await fetch("/__nox/app");
  if (answer.ok) setApp(await answer.json());
}
export const appInfo = () => info;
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
