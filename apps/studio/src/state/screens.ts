// Which screen is open. Every window has its own, and Studio stays loaded when it changes: a
// new `EditSession` takes the place of the last one, and the frames get the path of the screen that
// they load next.
import { nodeOf } from "../canvas/dom";
import { useSyncExternalStore } from "react";
import { resetFrames, whenSettled } from "../canvas/frames";
import { cancelGesture } from "../canvas/gesture";
import { aloneIn, leavePreview } from "../canvas/preview";
import { EditSession } from "../client";
import { openPath, rememberScreen, type Opened } from "../client/browser";
import { fetchVersion, followVersionsOf } from "../client/version";
import {
  moduleOf,
  type Layer,
  type Model,
  type SourceComponent,
} from "../../../../tooling/catalog";
import { appNews, appProject } from "./app";
import { componentNamed, screenOf } from "./component";
import { givenIn, placeholdersOf } from "./given";
import { viewsOfPage } from "./lead";
import { readModel } from "./html";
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
  onVanished,
  subscribe,
  type InFile,
  type Opening,
  isInside,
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
  setState,
  shownPreview,
} from "./store";

const PLACE = "nox-studio-component";
/** Keeps what of a file is open, for a reload of the page. */
function rememberPlace(file: string, inside: InFile) {
  if (inside.component !== undefined || inside.trail.length)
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
  if (inside.trail.length) {
    const others = pagesNow().filter((p) => p !== path);
    const [{ file: screen }] = inside.trail;
    if (others.length < pagesNow().length || !others.includes(screen))
      setPages(others.includes(screen) ? others : [...others, screen]);
    return rememberScreen(path);
  }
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
  { current: path, version, news }: Opened,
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
  let shown = followVersionsOf(path, version) ?? (await fetchVersion());
  // Something can have been typed since.
  dropped = (getState().editing ? undefined : await leaveTyping()) ?? dropped;
  // The types of the app were read meanwhile. Only the session that is still open heard of it.
  for (let known = news; known !== appNews(); ) {
    known = appNews();
    await edit.reload();
    followVersionsOf(path);
    shown = await fetchVersion();
  }
  settleInput();
  const next = shown ?? edit.getState();
  const inside = target && openedIn(next, target);
  const held = leaveWaiting();
  const { error, conflict, refused } = before.getState();
  const problem = error ?? conflict;
  const mark = before.refusalMark;
  remember(path, inside);
  leavePreview();
  connect(edit);
  followSheets(edit);
  resetFrames();
  replaceScreen(next, inside);
  selectAgain(target);
  // It was about the screen before, and nobody has seen it yet.
  if (problem)
    notify(
      [
        ...(refused.length ? [`${refused.join("; ")}.`] : []),
        problem.message,
      ].join(" "),
      "error",
    );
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
    const failed = before.takeRefusals(mark).at(-1)?.problem;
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
export function openScreen(path: string, target?: Target, led = false) {
  const done = openNow(path, target, led);
  screenComes(done);
  return done;
}
async function openNow(path: string, target: Target | undefined, led: boolean) {
  const turn = ++latest;
  // What is open already needs no answer.
  if (target && path === getState().model.file) {
    await enter({ current: path, news: appNews() }, target);
    return path;
  }
  const opened = await openPath(path);
  const model = opened.version?.model;
  const meant =
    target ??
    (path !== getState().model.file && opened.version && model
      ? await asPart(
          {
            model: readModel(model, opened.version.source),
            source: opened.version.source,
          },
          led,
        ).catch(() => undefined)
      : undefined);
  // Somebody was faster to choose another one than the dev server to answer.
  if (turn === latest) await enter(opened, meant);
  return opened.current;
}

/** Whether a component says that it gets something. */
const takesProps = (source: string, { start }: SourceComponent) =>
  !/^[\w$]*\s*(?::[^=]+)?(?:=\s*)?(?:async\s*)?(?:function\s*[\w$]*\s*)?\(\s*\)/.test(
    source.slice(start),
  );
type Use = { path: string; name: string };
const USES_MS = 3000;
/**
 * A file that only has a component of other files is no screen. It opens as one of the uses, with a
 * way back. Whoever chose the file decides, unless the component cannot do without properties.
 */
async function asPart(
  { model, source }: { model: Model; source: string },
  /** Studio goes there by itself, for example to a draft. */
  led: boolean,
  /** The window just opened, so nothing led there. */
  first = false,
): Promise<Target | undefined> {
  const shown = screenOf(model);
  const [exported] = shown?.exports ?? [];
  if (!shown || !exported || (!led && !takesProps(source, shown))) return;
  // The page has to be there to tell what it gives to its parts.
  await whenSettled();
  const state = getState();
  const near = [state.model.file, ...state.trail.map((stop) => stop.file)];
  const query = new URLSearchParams([
    ["path", model.file],
    ...shown.exports!.map((name) => ["export", name]),
    ...[...new Set(near)].map((path) => ["near", path]),
  ]);
  const answer = await fetch(`/__nox/component?${query}`, {
    signal: AbortSignal.timeout(USES_MS),
  });
  const { uses, screen }: { uses: Use[]; screen?: true } = answer.ok
    ? await answer.json()
    : { uses: [] };
  const [use] = uses;
  if (!use) return;
  const isUse = (l: Layer) => !!l.external && l.name === use.name;
  const here = !first && use.path === state.model.file;
  // The canvas knows best what the use on it gets.
  const seen = here
    ? (state.model.layers.find((l) => l.id === state.selected && isUse(l)) ??
      state.model.layers.find(isUse) ??
      wholeModel().layers.find((l) => isUse(l) && nodeOf(l.id)))
    : undefined;
  // Somebody said that it is a screen, which has examples then. A page on the canvas has more.
  if (screen && !seen) return;
  const elsewhere = seen
    ? undefined
    : here
      ? wholeModel()
      : await modelOfFile(use.path);
  const layer = seen ?? elsewhere?.layers.find(isUse);
  const from = seen && {
    id: seen.id,
    instance: seen.id === state.selected ? state.instance : 0,
    revision: state.model.revision,
  };
  return {
    exported,
    opening: {
      key: crypto.randomUUID(),
      sample: layer ? sampleProps(layer) : {},
      from,
      ...(here && aroundPart(use.name)),
    },
    trail:
      first || state.model.file === model.file
        ? [
            {
              file: use.path,
              selected: layer?.id ?? "",
              revision: elsewhere?.revision ?? "",
            },
          ]
        : [...state.trail, stopAt(state.selected)],
  };
}
async function modelOfFile(path: string) {
  const { client } = getSession();
  const { document } = await client.call("document.open", { path });
  const { model, source } = await client.call("document.preview", {
    document: document.id,
  });
  return readModel(model, source);
}
/** What a part goes on with of the page that it is opened from. */
function aroundPart(name: string): Pick<Opening, "place" | "beside"> {
  const { place, opening } = getState();
  const beside = viewsOfPage().flatMap((l) => (l.name === name ? [] : l.name));
  return {
    place: place?.route
      ? { path: place.path, route: place.route }
      : opening?.place,
    ...(beside.length && { beside }),
  };
}
/** How long a page may take to have its data again. */
const DATA_MS = 10_000;
/** Goes on with another view of the page that led here. */
export async function editBeside(name: string) {
  const { trail } = getState();
  await leaveComponent();
  const back = getState();
  if (back.trail.length >= trail.length) return;
  await whenSettled();
  // The page reads its data once more, and shows the view only then.
  const shown = () => viewsOfPage().find((l) => l.name === name);
  const isHere = () => {
    const { model, component } = getState();
    return model.file === back.model.file && component === back.component;
  };
  const until = Date.now() + DATA_MS;
  while (!shown() && isHere() && Date.now() < until)
    await new Promise((done) => setTimeout(done, 50));
  if (!isHere()) return;
  const view = shown();
  if (view) await editComponent(view.id);
  else notify(`The page does not show ${name} now.`);
}
/** Where somebody is now, to come back. */
function stopAt(selected: string): Stop {
  const { model, component, opening } = getState();
  const { file, revision } = model;
  return { selected, revision, file, component, opening };
}

/** A component to open by itself, or the place that somebody goes back to. */
type Target = Partial<Stop> & {
  /** The name that another file imports it by, if that is all that is known. */
  exported?: string;
  trail: readonly Stop[];
};
function openedIn(
  { model, source }: { model: Model; source: string },
  { exported, ...target }: Target,
): InFile {
  const { trail, opening } = target;
  if (exported === undefined && !target.component) return { opening, trail };
  const found =
    exported === undefined
      ? componentNamed(model, target.component)
      : model.components?.find((c) => c.exports?.includes(exported));
  // `export default () => …` has no name. The file shows nothing else.
  if (!found && exported === "default" && !screenOf(model))
    return { opening, trail };
  if (!found && exported !== undefined)
    throw new Error(
      `Studio does not find the code of ${exported === "default" ? "this component" : exported} in ${nameOf(model.file)}.`,
    );
  // It can have another name since, and then the file is all that is left to show.
  if (!found) return { trail: [] };
  const given = placeholdersOf(givenIn(source, found));
  return {
    component: found.name,
    opening: opening && { ...opening, sample: { ...given, ...opening.sample } },
    trail,
  };
}
/** Goes on with something else of the file that is open. The session and its history stay. */
async function changeHere(target: Target = { trail: [] }) {
  const { source, model } = getState();
  const inside = openedIn({ model: wholeModel(), source }, target);
  if (!isInside(getState()) && !isInside(inside)) return;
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

const say = (e: unknown, title: string) =>
  notify(e instanceof Error ? e.message : String(e), "error", title);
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
async function enterComponent(given: string) {
  const { revision } = getState().model;
  await whenSettled();
  const state = getState();
  const id = nameIn(given, revision, state.model.revision);
  const { model } = state;
  const own = model.layers.find((l) => l.id === id);
  // It can be inside of another component of the file.
  const layer = own ?? wholeModel().layers.find((l) => l.id === id);
  if (!layer || !isEditable(layer)) return;
  const trail = [...state.trail, stopAt(own ? id : "")];
  const opening: Opening = {
    key: crypto.randomUUID(),
    sample: sampleProps(layer),
    ...aroundPart(layer.name),
    from: {
      id,
      instance: id === state.selected ? state.instance : 0,
      revision: model.revision,
    },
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
    say(e, "The component was not opened");
  }
}
/** Opens the component that a layer is one use of, at one of the layers inside. */
export async function openInside(id: string, layer: string) {
  const { model, component } = getState();
  await editComponent(id);
  const now = getState();
  if (now.model.file === model.file && now.component === component)
    return false;
  if (!now.model.layers.some((l) => l.id === layer)) return false;
  select(layer);
  return true;
}
/** Goes back to one of the places that led here, or to the last one. */
export async function leaveComponent(to = getState().trail.length - 1) {
  const { trail, model } = getState();
  const stop = trail[to] ?? { file: model.file };
  const target = { ...stop, trail: trail.slice(0, Math.max(0, to)) };
  await openScreen(stop.file, target).catch((e) =>
    say(e, "The screen was not opened"),
  );
}
/** Goes back if the open component or its file does not exist any more, for example after undo. */
export function followComponents() {
  let leaving = false;
  const leave = async (text: string) => {
    if (leaving) return;
    leaving = true;
    await leaveComponent();
    leaving = false;
    notify(text);
  };
  onVanished((name, file) =>
    leave(`${name} is not in ${nameOf(file)} any more.`),
  );
  let gone = "";
  return subscribe(() => {
    const { edit, trail, model } = getState();
    if (!edit.deleted || !trail.length) return void (gone = "");
    const { file } = model;
    if (gone === file) return;
    gone = file;
    // With another name it is still there, and Studio offers to go on with that.
    void newNameOf(file).then((renamed) => {
      const now = getState();
      if (!renamed && now.edit.deleted && now.model.file === file)
        void leave(`${nameOf(file)} was deleted.`);
    });
  });
}
/** Where a reload of the page goes on, or how a file opens that is only a part of a screen. */
export async function reopenComponent() {
  const { source, model } = getState();
  const now = { model: wholeModel(), source };
  const target =
    rememberedPlace(model.file) ??
    (await asPart(now, false, true).catch(() => undefined));
  if (target) await changeHere(target).catch(() => {});
}

/**
 * Does the same for whoever clicks a screen, and says why it cannot be shown. `led` is for places
 * that Studio leads to, which nobody chose as a screen.
 */
export async function goToScreen(path: string, led = false) {
  try {
    await openScreen(path, undefined, led);
  } catch (e) {
    const { missing } = await whereAre([path]);
    if (missing.length) notify(`${nameOf(path)} was deleted or renamed.`);
    else say(e, "The screen was not opened");
    void checkPages().catch(() => {});
  }
}

/** Shows a page of the app at an address, or at its usual one. */
export async function goToPlace(path: string, address: string | undefined) {
  if (getState().model.file !== path || isInside(getState()))
    await goToScreen(path);
  const state = getState();
  if (state.model.file !== path) return;
  setState({
    address,
    // One with an address of its own would win.
    ...(shownPreview(state)?.address !== undefined && { shownState: "" }),
  });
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
  if (path) await goToScreen(path, true);
}
