import { themeTokens, type ThemeTokenKind } from "@lesomnus/nox";
import type { NodeCommand } from "../client";
import { knownVersion, latestVersion } from "../client/version";
import type { Plan } from "../frame/protocol";
import { cssOf, isToken } from "../frame/styles";
import {
  getSession,
  getState,
  idsOf,
  nameIn,
  propCommands,
  type Rect,
  type Value,
} from "../state/store";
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
/** The versions to draw something on. A frame can show the next one before Studio hears of it. */
function revisionsNow() {
  const { edit, model } = getState();
  return new Set([
    model.revision,
    edit.revision,
    edit.savedRevision,
    latestVersion(),
    ...dom.links.flatMap((link) => link?.mirror?.revision || []),
  ]);
}
function planFor(revision: string, index: number): Omit<Plan, "opened"> {
  const { model, frame, instance } = getState();
  const session = getSession();
  const names = (from: string, id: string) => nameIn(id, from, revision);
  const start = frameStart(index);
  return {
    revision,
    commands: [
      ...(revision === model.revision
        ? session.drawnNow()
        : session.overlayAt(revision, knownVersion(revision)?.model)),
      ...local.commands.flatMap((c) => {
        const id = names(local.revision, c.id);
        return id ? [{ ...c, id }] : [];
      }),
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
/** Tell every frame what to draw. A frame draws only what belongs to the version it shows. */
export function draw() {
  const { mode, passing, opened, model } = getState();
  const design = mode === "design";
  const props = getState().previewProps[model.file];
  const revisions = revisionsNow();
  dom.links.forEach((link, index) => {
    if (!link) return;
    const plans = [...revisions].map(
      (revision): Plan => ({
        ...planFor(revision, index),
        opened: design
          ? opened.ids.flatMap(
              (id) => nameIn(id, opened.revision, revision) || [],
            )
          : [],
      }),
    );
    link.show({ theme: themeNow(), design, passing, plans, props });
  });
}
/**
 * Draws the latest position of a drag on the elements that change, without React in between. A
 * frame that is slower than the pointer leaves positions out.
 */
export function drawLive() {
  dom.links.forEach((link, index) =>
    link?.live(() => ({
      plans: [...revisionsNow()].map((revision) => planFor(revision, index)),
      watch: watched(index),
    })),
  );
}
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

export function clearPreview() {
  if (!local.commands.length) return;
  local = { commands: [], revision: "" };
  draw();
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
