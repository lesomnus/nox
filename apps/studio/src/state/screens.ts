// Which screen is open. Every window has its own, and Studio stays loaded when it changes: a
// new `EditSession` takes the place of the last one, and the frames get the path of the screen that
// they load next.
import { useSyncExternalStore } from "react";
import { resetFrames } from "../canvas/frames";
import { cancelGesture } from "../canvas/gesture";
import { leavePreview } from "../canvas/preview";
import { EditSession } from "../client";
import { openPath, rememberScreen, type Opened } from "../client/browser";
import { fetchVersion, followVersionsOf } from "../client/version";
import { leaveTyping } from "./guard";
import { load, save } from "./persist";
import {
  connect,
  getSession,
  getState,
  leaveWaiting,
  nameOf,
  notify,
  replaceScreen,
  saveText,
  settleInput,
  takeOffered,
  typedIn,
} from "./store";

type Recent = { files: string[] };
const RECENT = 12;
/** The files that were open, with the last one first. */
export const recentFiles = () => load<Recent>("recent").files ?? [];
function remember(path: string) {
  const { file } = getState().model;
  const files = [...new Set([path, file, ...recentFiles()])];
  save("recent", { files: files.slice(0, RECENT) });
  setPages(withPage(path));
  // The window goes back to it when the dev server was started again.
  rememberScreen(path);
}

const PAGES = 12;
/** The screens in the left panel. They keep their places, unlike the recent files. */
let pages: readonly string[] | undefined;
const watching = new Set<() => void>();
function setPages(next: readonly string[]) {
  pages = next;
  save("pages", { files: next });
  for (const listener of [...watching]) listener();
}
const pagesNow = () =>
  (pages ??= [
    ...new Set([...(load<Recent>("pages").files ?? []), getState().model.file]),
  ]);
/** Adds a screen at the end. Then the one that was not open for the longest time has to go. */
function withPage(path: string) {
  const all = pagesNow();
  if (all.includes(path)) return all;
  const recent = recentFiles();
  const age = (p: string) => (recent.includes(p) ? recent.indexOf(p) : RECENT);
  const oldest = all.reduce((a, b) => (age(b) > age(a) ? b : a));
  const left = all.length < PAGES ? all : all.filter((p) => p !== oldest);
  return [...left, path];
}
export const closePage = (path: string) =>
  setPages(pagesNow().filter((p) => p !== path));
export const usePages = () =>
  useSyncExternalStore((listener) => {
    watching.add(listener);
    return () => void watching.delete(listener);
  }, pagesNow);

/** How long an edit may take that is still being saved. */
const PATIENCE_MS = 3000;

async function change({ current: path, version }: Opened) {
  const before = getSession();
  if (getState().model.file === path) return;
  cancelGesture();
  const { editing } = getState();
  // Whoever chose the screen left the field to do so. If one is in use, it came as a surprise.
  let dropped = editing ? undefined : await leaveTyping();
  settleInput();
  const typed = editing && (!editing.lost || editing.lost === "waits");
  // Somebody else can have the file. What waits for it is saved there, also if that takes longer.
  leaveWaiting(
    typed ? () => void saveText(editing, typedIn(editing)) : undefined,
  );
  const inTime = await Promise.race([
    before.unlock().then(() => true),
    new Promise<boolean>((resolve) =>
      setTimeout(() => resolve(false), PATIENCE_MS),
    ),
  ]);
  const edit = await EditSession.open(before.client, path);
  const shown = followVersionsOf(path, version) ?? (await fetchVersion());
  // Something can have been typed since.
  dropped = (getState().editing ? undefined : await leaveTyping()) ?? dropped;
  settleInput();
  const held = leaveWaiting();
  const problem = before.getState().error ?? before.getState().conflict;
  remember(path);
  leavePreview();
  connect(edit);
  resetFrames();
  replaceScreen(shown ?? edit.getState());
  // It was about the screen before, and nobody has seen it yet.
  if (problem) notify(problem.message, "error");
  const file = nameOf(before.getState().model.file);
  if (dropped && !problem)
    notify(
      `Another screen opened while you typed “${dropped.text}”${dropped.name && ` in ${dropped.name}`}. It was not saved to ${file}.`,
      "error",
    );
  if (inTime) return void before.settled().then(() => before.close());
  if (held)
    notify(
      `Somebody else is editing ${file}. What you changed there is saved when that is done.`,
    );
  void before.settled().then(() => {
    const { error, conflict } = before.getState();
    const failed = error ?? conflict;
    if (failed)
      notify(
        `Your change of ${file} was not saved: ${failed.message}`,
        "error",
      );
    else notify(`Your change of ${file} is saved.`);
    void before.close();
  });
}

let running: { path: string; done: Promise<void> } | undefined;
/** Shows another screen, after the one that is on its way. */
function enter(opened: Opened) {
  if (running?.path === opened.current) return running.done;
  const last = running?.done ?? Promise.resolve();
  const done = last.catch(() => {}).then(() => change(opened));
  const own = { path: opened.current, done };
  running = own;
  const end = () => {
    if (running === own) running = undefined;
  };
  done.then(end, end);
  return done;
}

let latest = 0;
/** Opens another TSX file of the workspace here. Returns its path once this window shows it. */
export async function openScreen(path: string) {
  const turn = ++latest;
  const opened = await openPath(path);
  // Somebody was faster to choose another one than the dev server to answer.
  if (turn === latest) await enter(opened);
  return opened.current;
}

/** Takes the undo or redo step in another file that was offered, and shows that file. */
export async function stepElsewhere() {
  const path = await takeOffered();
  if (path)
    await openScreen(path).catch((e: Error) => notify(e.message, "error"));
}
