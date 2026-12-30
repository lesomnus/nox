import { replaceFrames } from "../canvas/frames";
import { gestureActive } from "../canvas/gesture";
import { connected, LAYERS_EVENT } from "../client/fresh";
import { hot } from "../client/hot";
import { forgetModels } from "../client/models";
import { APP_EVENT, fetchVersion, forgetVersions } from "../client/version";
import type { AppInfo } from "../../vite/app";
import { appInfo, fetchApp, moreNews, setApp } from "./app";
import { takeAppWith } from "./known";
import { adoptNetwork } from "./network";
import { getSession, getState, showScreen } from "./store";

let next: AppInfo | undefined;
/** Takes over what the dev server learned about the app, with the layers that it changes. */
async function adopt() {
  // The layers under the pointer stay what they are until it is up.
  if (gestureActive()) return void setTimeout(() => void inTurn(adopt), 200);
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
  await renew();
}

/** Asks for the layers of the open screen again. */
async function renew() {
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

let taking: Promise<void> | undefined;
/** One after another, so that whoever waits for the last one has what all of them brought. */
function inTurn(work: () => Promise<void>) {
  const done = (taking ?? Promise.resolve()).then(work).catch(() => {});
  taking = done;
  return done;
}
/** Takes over the types of the app as they are now, and waits for the layers that they change. */
async function takeApp() {
  const now = await fetchApp();
  if (now) next = now;
  await inTurn(adopt);
}

export function followApp() {
  takeAppWith(takeApp);
  let heard = false;
  hot?.on(APP_EVENT, (info: AppInfo) => {
    heard = true;
    next = info;
    void inTurn(adopt);
  });
  hot?.on(LAYERS_EVENT, (path: string) => {
    // For a screen that is being opened.
    moreNews();
    if (path === getState().model.file) void inTurn(renew);
  });
  // Nobody told this page what came between its first question and now.
  const catchUp = async () => {
    await connected();
    const now = await fetchApp();
    if (heard || !now) return;
    next = now;
    await inTurn(adopt);
  };
  void catchUp().catch(() => {});
}
