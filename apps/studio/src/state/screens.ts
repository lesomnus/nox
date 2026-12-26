// Which screen is open. Every window has its own, and Studio stays loaded when it changes: a
// new `EditSession` takes the place of the last one, and the frames get the path of the screen that
// they load next.
import { useSyncExternalStore } from "react";
import { resetFrames } from "../canvas/frames";
import { cancelGesture } from "../canvas/gesture";
import { aloneIn, leavePreview } from "../canvas/preview";
import { EditSession } from "../client";
import { openPath, rememberScreen, type Opened } from "../client/browser";
import { fetchVersion, followVersionsOf } from "../client/version";
import { moduleOf, type Layer, type Model } from "../../../../tooling/catalog";
import { appProject } from "./app";
import { componentNamed } from "./component";
import { sampleProps } from "./samples";
import { whereAre } from "./files";
import { leaveTyping } from "./guard";
import { load, save } from "./persist";
import { followSheets } from "./sheets";
import {
  connect,
  nameIn,
  select,
  wholeModel,
  type InFile,
  type Opening,
  type Stop,
  getSession,
  getState,
  leaveWaiting,
  nameOf,
  notify,
  replaceScreen,
  screenComes,
  saveText,
  settleInput,
  takeOffered,
  typedIn,
} from "./store";

const PLACE = "nox-studio-component";
/** Keeps what of a file is open, for a reload of the page. */
function rememberPlace(file: string, inside: InFile) {
  if (inside.component)
    sessionStorage.setItem(PLACE, JSON.stringify({ file, ...inside }));
  else sessionStorage.removeItem(PLACE);
}
function rememberedPlace(file: string): Target | undefined {
  try {
    const last = JSON.parse(sessionStorage.getItem(PLACE) ?? "null");
    return last?.file === file && Array.isArray(last.trail) ? last : undefined;
  } catch {
    return undefined;
  }
}

type Recent = { files: string[] };
const RECENT = 12;
/** The files that were open, with the last one first. */
export const recentFiles = () => load<Recent>("recent").files ?? [];
function remember(path: string, inside: InFile = { trail: [] }) {
  const { file } = getState().model;
  rememberPlace(path, inside);
  // A component is only a part of the screen that led there.
  if (inside.trail.length) return rememberScreen(path);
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
const listen = (listener: () => void) => {
  watching.add(listener);
  return () => void watching.delete(listener);
};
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
/** The files that were deleted. They stay in the list, because a file can come back. */
let gone: readonly string[] = [];
export const useGone = () => useSyncExternalStore(listen, () => gone);
/** Finds out what happened to the files in the list, and follows those with a new name. */
export async function checkPages() {
  const { missing, renamed } = await whereAre([
    ...new Set([...pagesNow(), ...recentFiles()]),
  ]);
  const { file } = getState().model;
  // The open screen keeps its name until somebody goes on with the new one.
  const now = (path: string) =>
    path === file ? path : (renamed[path] ?? path);
  const next = [...new Set(pagesNow().map(now))];
  save("recent", { files: [...new Set(recentFiles().map(now))] });
  gone = missing.filter((path) => now(path) === path);
  setPages(next);
}
/** The new name of the open file, if somebody renamed it. */
export const newNameOf = async (path: string) =>
  (await whereAre([path])).renamed[path];
export const closePage = (path: string) =>
  setPages(pagesNow().filter((p) => p !== path));
export const usePages = () => useSyncExternalStore(listen, pagesNow);

/** How long an edit may take that is still being saved. */
const PATIENCE_MS = 3000;

async function change(
  { current: path, version }: Opened,
  target: Target | undefined,
) {
  const before = getSession();
  if (getState().model.file === path) return changeHere(target);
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
  const next = shown ?? edit.getState();
  const inside = target && openedIn(next.model, target);
  const held = leaveWaiting();
  const problem = before.getState().error ?? before.getState().conflict;
  remember(path, inside);
  leavePreview();
  connect(edit);
  followSheets(edit);
  resetFrames();
  replaceScreen(next, inside);
  selectAgain(target);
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

let running: { path: string; target?: Target; done: Promise<void> } | undefined;
/** Shows another screen, after the one that is on its way. */
function enter(opened: Opened, target?: Target) {
  if (running?.path === opened.current && running.target === target)
    return running.done;
  const last = running?.done ?? Promise.resolve();
  const done = last.catch(() => {}).then(() => change(opened, target));
  const own = { path: opened.current, target, done };
  running = own;
  const end = () => {
    if (running === own) running = undefined;
  };
  done.then(end, end);
  return done;
}

let latest = 0;
/**
 * Opens another TSX file of the workspace here, or a component of one. Returns its path once this
 * window shows it.
 */
export function openScreen(path: string, target?: Target) {
  const done = openNow(path, target);
  screenComes(done);
  return done;
}
async function openNow(path: string, target?: Target) {
  const turn = ++latest;
  const opened = await openPath(path);
  // Somebody was faster to choose another one than the dev server to answer.
  if (turn === latest) await enter(opened, target);
  return opened.current;
}

/** A component to open by itself, or the place that somebody goes back to. */
type Target = Partial<Stop> & {
  /** The name that another file imports it by, if that is all that is known. */
  exported?: string;
  trail: readonly Stop[];
};
function openedIn(model: Model, { exported, ...target }: Target) {
  const { trail } = target;
  if (exported === undefined && !target.component) return { trail };
  const found =
    exported === undefined
      ? componentNamed(model, target.component)
      : model.components?.find((c) => c.exports?.includes(exported));
  if (!found && exported !== undefined)
    throw new Error(
      `Studio does not find the code of ${exported === "default" ? "this component" : exported} in ${nameOf(model.file)}.`,
    );
  // It can have another name since, and then the file is all that is left to show.
  return found
    ? { component: found.name, opening: target.opening, trail }
    : { trail: [] };
}
/** Goes on with something else of the file that is open. The session and its history stay. */
async function changeHere(target: Target = { trail: [] }) {
  const { component, source, model } = getState();
  const inside = openedIn(wholeModel(), target);
  if (!component && !("component" in inside)) return;
  cancelGesture();
  const { editing } = getState();
  if (editing) void saveText(editing, typedIn(editing));
  settleInput();
  remember(model.file, inside);
  leavePreview();
  const before = aloneIn(getState());
  replaceScreen({ model: wholeModel(), source }, inside);
  // A component that is declared in another one is edited where that one is shown.
  if (aloneIn(getState())?.key !== before?.key) resetFrames();
  selectAgain(target);
}
/** The layer that was selected when somebody left for a component. */
function selectAgain({ selected, revision }: Partial<Stop> = {}) {
  if (!selected || !revision) return;
  const { model } = getState();
  const id = nameIn(selected, revision, model.revision);
  if (id && model.layers.some((l) => l.id === id)) select(id);
}

const say = (e: unknown) =>
  notify(e instanceof Error ? e.message : String(e), "error");
/** Whether the source of a component is a part of the app, and not of Nox or of a package. */
export function isEditable(layer: Layer) {
  if (layer.local) return true;
  if (!layer.external || !layer.module) return false;
  const { file } = getState().model;
  return moduleOf(appProject(), file, layer.module).startsWith("/");
}
/** Opens the component that a layer is one use of. */
export function editComponent(id = getState().selected) {
  const done = enterComponent(id);
  screenComes(done);
  return done;
}
async function enterComponent(id: string) {
  const state = getState();
  const { model } = state;
  const layer = model.layers.find((l) => l.id === id);
  if (!layer || !isEditable(layer)) return;
  const at = { selected: id, revision: model.revision };
  const trail = [
    ...state.trail,
    {
      ...at,
      file: model.file,
      component: state.component,
      opening: state.opening,
    },
  ];
  const opening: Opening = {
    key: crypto.randomUUID(),
    sample: sampleProps(layer),
    from: { id, instance: state.instance, revision: model.revision },
  };
  try {
    if (layer.definition) {
      const { start } = layer.definition;
      const own = wholeModel().components?.find((c) => c.start === start);
      if (!own) throw new Error(`Studio cannot open ${layer.name} by itself.`);
      return await changeHere({ component: own.name, opening, trail });
    }
    const query = new URLSearchParams({ file: model.file, name: layer.name });
    const answer = await fetch(`/__nox/component?${query}`);
    const { home } = answer.ok ? await answer.json() : { home: undefined };
    if (!home?.path.endsWith(".tsx"))
      throw new Error(
        home
          ? `${layer.name} is in ${nameOf(home.path)}. Studio edits TSX files.`
          : `Studio does not find the file of ${layer.name}.`,
      );
    await openScreen(home.path, { exported: home.name, opening, trail });
  } catch (e) {
    say(e);
  }
}
/** Goes back to one of the places that led here, or to the last one. */
export async function leaveComponent(to = getState().trail.length - 1) {
  const { trail, model } = getState();
  const stop = trail[to] ?? { file: model.file };
  const target = { ...stop, trail: trail.slice(0, Math.max(0, to)) };
  await openScreen(stop.file, target).catch(say);
}
/** Where a reload of the page goes on. */
export async function reopenComponent() {
  const { file } = getState().model;
  const last = rememberedPlace(file);
  if (last) await changeHere(last).catch(() => {});
}

/** Does the same for whoever clicks a screen, and says why it cannot be shown. */
export async function goToScreen(path: string) {
  try {
    await openScreen(path);
  } catch (e) {
    const { missing } = await whereAre([path]);
    if (missing.length) notify(`${nameOf(path)} was deleted or renamed.`);
    else notify(e instanceof Error ? e.message : String(e), "error");
    void checkPages().catch(() => {});
  }
}

/** Goes on with a file that has another name now, which takes the place of the old one. */
export async function followName(from: string, to: string) {
  await goToScreen(to);
  if (getState().model.file !== to) return;
  const others = pagesNow().filter((path) => path !== to);
  setPages(others.map((path) => (path === from ? to : path)));
}

/** Takes the undo or redo step in another file that was offered, and shows that file. */
export async function stepElsewhere() {
  const path = await takeOffered();
  if (path) await goToScreen(path);
}
