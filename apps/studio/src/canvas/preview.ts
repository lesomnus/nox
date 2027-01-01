import { themeTokens, type ThemeTokenKind } from "@lesomnus/nox";
import type { Layer } from "../../../../tooling/catalog";
import type { NodeCommand } from "../client";
import { appInfo } from "../state/app";
import { hiddenNow } from "../state/aside";
import { changeClasses } from "../source/classes";
import { splitClasses, stylesOf } from "../state/tailwind";
import { knownVersion, latestVersion } from "../client/version";
import type { Alone, Drawn, Plan } from "../frame/protocol";
import { cssOf, isToken } from "../frame/styles";
import {
  getSession,
  getState,
  idsOf,
  nameIn,
  propCommands,
  shownPreview,
  type Rect,
  type StudioState,
  type Value,
  wholeModel,
} from "../state/store";
import { componentNamed, outermost, screenOf } from "../state/component";
import { parentOf } from "../state/tree";
import { dom, frameStart } from "./dom";
import { watched } from "./follow";

export const tokensOf = (kind?: ThemeTokenKind) =>
  kind ? Object.keys(themeTokens[kind]) : [];
export { cssOf, isToken };

let probe: HTMLElement | undefined;
/** Resolve CSS with the theme of Studio. */
export function resolveCss(property: string, value: string) {
  if (!probe) {
    probe = document.createElement("div");
    probe.hidden = true;
    document.body.append(probe);
  }
  probe.style.cssText = "";
  probe.style.setProperty(property, value);
  const known = probe.style.getPropertyValue(property);
  return known ? getComputedStyle(probe) : undefined;
}
/** Pixels of a number, token or absolute CSS length; undefined for the rest. */
export function measure(value: Value | undefined, kind?: ThemeTokenKind) {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return undefined;
  const css = cssOf(value, kind);
  const width =
    dom.link?.mirror?.snapshot.tokens[css] ??
    resolveCss("width", css)?.width ??
    "";
  return /^[\d.]+px$/.test(width) ? parseFloat(width) : undefined;
}
export const toPixels = (value: Value | undefined, kind?: ThemeTokenKind) =>
  measure(value, kind) ?? 0;
/** The token closest to a pixel value, so a token stays a token. */
export function nearestToken(px: number, kind: ThemeTokenKind) {
  const distance = (name: string) => Math.abs(toPixels(name, kind) - px);
  return tokensOf(kind).reduce((best, name) =>
    distance(name) < distance(best) ? name : best,
  );
}

// What is typed or pointed at is only drawn. A drag is drawn from `edit.overlay`, until the
// app itself renders the draft.
let local: { commands: NodeCommand[]; revision: string } = {
  commands: [],
  revision: "",
};
/** The elements that follow the pointer, and where their top-left corners belong. */
let carried:
  | {
      ids: readonly string[];
      revision: string;
      to: { x: number; y: number }[];
      home?: Home;
    }
  | undefined;
/** The container of the carried elements before the drag, and the one they go to now. */
type Home = { from?: string; to?: string };
/**
 * Whether a version still has the carried elements inside a container that they left again. Until
 * the next version is there, they must not take up space in it.
 */
function strays(revision: string) {
  const { ids, revision: base, home } = carried!;
  if (!home?.to || revision === base) return false;
  const layers = (
    getSession().modelOf(revision) ?? knownVersion(revision)?.model
  )?.layers;
  const parent = layers && parentOf(layers, nameIn(ids[0], base, revision))?.id;
  return (
    !!parent &&
    ![home.from, home.to].some(
      (id) => id && nameIn(id, base, revision) === parent,
    )
  );
}
/** What the classes of the saved file were, and which ones it got a moment ago. */
const built = {
  revision: "",
  classes: new Set<string>(),
  fresh: new Set<string>(),
};
/**
 * The frame stops to draw a class when its CSS is there. Tailwind may never write it, for example
 * because it does not read the file, and then the page has to show that.
 */
const NEVER_MS = 15_000;
const layersAt = (revision: string) => {
  const { model } = getState();
  return model.revision === revision
    ? model.layers
    : (getSession().modelOf(revision) ?? knownVersion(revision)?.model)?.layers;
};
const classNames = (layer: Layer) =>
  splitClasses(
    String(layer.fields.find((f) => f.name === "className")?.value ?? ""),
  );
function followSaved(revision: string) {
  if (built.revision === revision) return;
  const layers = layersAt(revision);
  if (!layers) return;
  const now = new Set(layers.flatMap((l) => (l.html ? classNames(l) : [])));
  if (built.revision)
    for (const name of now)
      if (!built.classes.has(name)) {
        built.fresh.add(name);
        setTimeout(() => built.fresh.delete(name) && draw(), NEVER_MS);
      }
  Object.assign(built, { revision, classes: now });
}
/**
 * Tailwind writes the CSS of a class when the file has it, which it does not during a drag. Until
 * then, the style that a new class stands for is drawn.
 */
function classStyles(
  commands: readonly NodeCommand[],
  revision: string,
): Drawn[] {
  const theme = appInfo().utilities;
  if (!theme) return [];
  const about = commands.filter(
    (c) => c.type === "class" || ("name" in c && c.name === "className"),
  );
  const after = (classes: readonly string[], c: NodeCommand) =>
    c.type === "class"
      ? changeClasses(classes, c)
      : c.type === "set"
        ? splitClasses(String(c.value))
        : [];
  return (layersAt(revision) ?? []).flatMap((layer) => {
    if (!layer.html) return [];
    const classes = about
      .filter((c) => c.id === layer.id)
      .reduce(after, classNames(layer));
    const isNew = (name: string) =>
      !built.classes.has(name) || built.fresh.has(name);
    if (!classes.some(isNew)) return [];
    // What `style` says wins over every class.
    const styled = (name: string) =>
      layer.fields.some(
        (f) =>
          (f.name === name || f.name === `style/${name}`) &&
          f.value !== undefined &&
          f.utility === undefined,
      );
    return stylesOf(classes, theme, isNew).flatMap(
      ({ name, value, utility }): Drawn[] =>
        styled(name)
          ? []
          : [
              {
                ...{ type: "set", id: layer.id, name: "style" },
                ...{ path: [name], value, of: utility },
              },
            ],
    );
  });
}
/** The versions to draw something on. A frame can show the next one before Studio hears of it. */
function revisionsNow() {
  const { edit, model } = getState();
  return new Set([
    model.revision,
    edit.revision,
    edit.savedRevision,
    latestVersion(),
    ...[...dom.links, dom.spare].flatMap(
      (link) => link?.mirror?.revision || [],
    ),
  ]);
}
type Drawing = Omit<Plan, "opened" | "hidden">;
function planFor(revision: string, index: number): Drawing {
  const { model, frame, instance } = getState();
  const session = getSession();
  const names = (from: string, id: string) => nameIn(id, from, revision);
  const start = frameStart(index);
  const commands = [
    ...(revision === model.revision
      ? session.drawnNow()
      : session.overlayAt(revision, knownVersion(revision)?.model)),
    ...local.commands.flatMap((c) => {
      const id = names(local.revision, c.id);
      return id ? [{ ...c, id }] : [];
    }),
  ];
  return {
    revision,
    // A class draws nothing by itself.
    commands: [
      ...commands.filter((c) => c.type !== "class"),
      ...classStyles(commands, revision),
    ],
    ...(carried &&
      index === frame && {
        carried: {
          ids: carried.ids.map((id) => names(carried!.revision, id)),
          instance,
          to: carried.to.map(({ x, y }) => ({ x: x - start, y })),
          strays: strays(revision),
        },
      }),
  };
}
/** What the frames render of the file, if that is not its screen. */
export function aloneIn({
  component,
  opening,
  shows,
  trail,
}: StudioState): Alone | undefined {
  if (!opening) return;
  // The only component of its file, which has no name.
  if (!component) return trail.length ? { ...opening, whole: true } : undefined;
  const model = wholeModel();
  const open = componentNamed(model, component);
  // One that is declared inside of another one cannot be shown without it.
  const shown = open && !open.top ? outermost(model, open) : open;
  if (shown && !open!.top && shown === screenOf(model, shows)) return;
  const whole = !!shown && shown === screenOf(model, shows);
  return { ...opening, name: shown?.name ?? component, whole };
}
const handlersOf = (file: string) =>
  appInfo()
    .screenProps?.[file]?.filter((p) => p.handler && !p.optional)
    .map((p) => p.name);
/** Tell every frame what to draw. A frame draws only what belongs to the version it shows. */
export function draw() {
  const state = getState();
  const { edit, mode, passing, opened } = state;
  const design = mode === "design";
  if (appInfo().utilities) followSaved(edit.savedRevision);
  const revisions = revisionsNow();
  const dropped = getSession().dropped();
  const aside = hiddenNow();
  [...dom.links, dom.spare].forEach((link) => {
    if (!link) return;
    const { index } = link;
    const plans = [...revisions].map(
      (revision): Plan => ({
        ...planFor(revision, index),
        opened: design
          ? opened.ids.flatMap(
              (id) => nameIn(id, opened.revision, revision) || [],
            )
          : [],
        hidden: design
          ? aside.hidden.flatMap(
              (id) => nameIn(id, aside.revision, revision) || [],
            )
          : [],
      }),
    );
    const preview = shownPreview(state, index < 0 ? state.frame : index);
    link.show({
      file: state.model.file,
      component: aloneIn(state),
      theme: themeNow(),
      themed: !!state.screenTheme,
      design,
      passing,
      plans,
      dropped,
      props: preview?.props,
      handlers: handlersOf(state.model.file),
      situation: preview?.name,
      address: preview?.address ?? state.address,
      shell: state.shell,
      devices: appInfo().devices,
    });
  });
}
/**
 * Draws the latest position of a drag on the elements that change, without React in between. A
 * frame that is slower than the pointer leaves positions out.
 */
export function drawLive(typed = false) {
  const go = (index: number) =>
    dom.links[index]?.live(() => ({
      plans: [...revisionsNow()].map((revision) => planFor(revision, index)),
      watch: watched(index),
      typed,
    }));
  if (!typed) return dom.links.forEach((_, index) => go(index));
  const { frame } = getState();
  go(frame);
  // The same text in all of them at once takes longer than a frame of the browser has.
  dom.links.forEach((_, index) => index !== frame && behind.add(index));
  if (behind.size && !waiting) waiting = requestAnimationFrame(next);
  function next() {
    const [index] = behind;
    behind.delete(index);
    waiting = behind.size ? requestAnimationFrame(next) : 0;
    go(index);
  }
}
/** The frames beside the one that somebody types in, which take turns. */
const behind = new Set<number>();
let waiting = 0;
const themeNow = () =>
  getState().screenTheme ??
  (document.documentElement.dataset.uiTheme === "light" ? "light" : "dark");
/** Whether the canvas shows a version that has the carried elements where they no longer go. */
export const straying = () => !!carried && strays(getState().model.revision);
/** Where the carried elements will be when they are let go. */
export function carriedSlot(): Rect | undefined {
  const slot = dom.link?.mirror?.snapshot.slot;
  return (
    carried && slot && { ...slot, x: slot.x + frameStart(getState().frame) }
  );
}

/** Forgets what is drawn on a screen that is not open any more. */
export function leavePreview() {
  local = { commands: [], revision: "" };
  carried = undefined;
  Object.assign(built, { revision: "", classes: new Set(), fresh: new Set() });
}
export function clearPreview() {
  if (!local.commands.length) return;
  local = { commands: [], revision: "" };
  draw();
}
/** Clears what is shown now after some time, but not what somebody has typed since. */
export function clearPreviewAfter(ms: number) {
  const shown = local;
  setTimeout(() => {
    if (local === shown) clearPreview();
  }, ms);
}
/** Put down the elements of `carry`. */
export function putDown() {
  if (!carried) return;
  carried = undefined;
  draw();
}
export function previewProps(id: string, values: Record<string, Value>) {
  const commands = idsOf(id).flatMap((id) => propCommands(id, values));
  local = { commands, revision: getState().model.revision };
  draw();
}
/**
 * The same for a value that somebody types, or for none. Every key would be too much for a frame that
 * draws and measures all of the screen again, so it goes the way of a drag.
 */
export function typeProps(id: string, values?: Record<string, Value>) {
  const commands = values
    ? idsOf(id).flatMap((id) => propCommands(id, values))
    : [];
  if (!commands.length && !local.commands.length) return;
  local = { commands, revision: getState().model.revision };
  drawLive(true);
}
/** Draws styles on an element that the file says elsewhere, such as in a style sheet. */
export function previewStyle(id: string, styles: Record<string, Value>) {
  const commands = idsOf(id).flatMap((id) =>
    Object.entries(styles).map(
      ([name, value]): NodeCommand => ({
        ...{ type: "set", id, name: "style" },
        ...{ path: [name], value },
      }),
    ),
  );
  local = { commands, revision: getState().model.revision };
  draw();
}
/**
 * Let elements follow the pointer while the others make room. IDs belong to `revision`. The next
 * `draw` or `drawLive` shows it.
 */
export function carry(
  ids: readonly string[],
  revision: string,
  to: { x: number; y: number }[],
  home?: Home,
) {
  carried = { ids, revision, to, home };
}
