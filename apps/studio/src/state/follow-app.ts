import { replaceFrames } from "../canvas/frames";
import { gestureActive } from "../canvas/gesture";
import { connected } from "../client/fresh";
import { hot } from "../client/hot";
import { forgetModels } from "../client/models";
import { APP_EVENT, fetchVersion, forgetVersions } from "../client/version";
import type { AppInfo } from "../../vite/app";
import { appInfo, fetchApp, setApp } from "./app";
import { adoptNetwork } from "./network";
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
  const last = appInfo();
  const before = known(last);
  setApp(info);
  const { network } = info;
  const opens = JSON.stringify(network) !== JSON.stringify(last.network);
  if (network && opens) adoptNetwork(network);
  // A frame has what is around the screen from the moment it loads.
  const around = ({ setup, withoutNox }: AppInfo) => `${setup} ${withoutNox}`;
  if ((network && opens) || around(info) !== around(last)) replaceFrames();
  if (before === known(info)) return;
  forgetModels();
  forgetVersions();
  await getSession().reload();
  for (;;) {
    const { file, revision } = getState().model;
    const version = await fetchVersion(revision);
    const { model } = getState();
    // An edit or another screen can come before the answer, which must not take the canvas back.
    if (model.file === file && model.revision !== revision) continue;
    if (version && model.file === file) showScreen(version);
    return;
  }
}

export function followApp() {
  let heard = false;
  hot?.on(APP_EVENT, (info: AppInfo) => {
    heard = true;
    next = info;
    void adopt().catch(() => {});
  });
  // Nobody told this page what came between its first question and now.
  const catchUp = async () => {
    await connected();
    const now = await fetchApp();
    if (heard || !now) return;
    next = now;
    await adopt();
  };
  void catchUp().catch(() => {});
}
