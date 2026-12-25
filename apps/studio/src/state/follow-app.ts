import { gestureActive } from "../canvas/gesture";
import { hot } from "../client/hot";
import { forgetModels } from "../client/models";
import { APP_EVENT, fetchVersion, forgetVersions } from "../client/version";
import type { AppInfo } from "../../vite/app";
import { appInfo, setApp } from "./app";
import { getSession, getState, showScreen } from "./store";

let next: AppInfo | undefined;
/** Takes over what the dev server learned about the app, with the layers that it changes. */
async function adopt() {
  // The layers under the pointer stay what they are until it is up.
  if (gestureActive()) return void setTimeout(adopt, 200);
  const info = next;
  if (!info) return;
  next = undefined;
  const known = ({ project, utilities }: AppInfo) =>
    JSON.stringify([project, utilities]);
  const before = known(appInfo());
  setApp(info);
  if (before === known(info)) return;
  forgetModels();
  forgetVersions();
  await getSession().reload();
  const version = await fetchVersion(getState().model.revision);
  if (version) showScreen(version);
}

export function followApp() {
  hot?.on(APP_EVENT, (info: AppInfo) => {
    next = info;
    void adopt().catch(() => {});
  });
}
