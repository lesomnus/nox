import { themeTokens, type ThemeTokenKind } from "@lesomnus/nox";
import type { NodeCommand } from "../client";
import { appInfo } from "../state/app";
import { changedStyles, splitClasses } from "../state/tailwind";
import { knownVersion, latestVersion } from "../client/version";
import type { Plan } from "../frame/protocol";
import { cssOf, isToken } from "../frame/styles";
import {
  getSession,
  getState,
  idsOf,
  nameIn,
  propCommands,
  shownPreview,
  type Rect,
  type Value,
} from "../state/store";
import { parentOf } from "../state/tree";
import { dom, frameStart } from "./dom";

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
/**
 * Tailwind writes the CSS of a class when a file has it. Until then, the style that a new class
 * stands for is drawn.
 */
function withStyles(command: NodeCommand, revision: string): NodeCommand[] {
  const theme = appInfo().utilities;
  if (
    !theme ||
    command.type !== "set" ||
    command.name !== "className" ||
    typeof command.value !== "string"
  )
    return [command];
  const { model } = getState();
  const { id } = command;
  const layer = (
    model.revision === revision
      ? model
      : (getSession().modelOf(revision) ?? knownVersion(revision)?.model)
  )?.layers.find((l) => l.id === id);
  if (!layer?.html) return [command];
  const now = layer.fields.find((f) => f.name === "className")?.value;
  const styles = changedStyles(
    splitClasses(String(now ?? "")),
    splitClasses(command.value),
    theme,
  );
  return [
    command,
    ...Object.entries(styles).map(
      ([name, value]): NodeCommand => ({
        ...{ type: "set", id, name: "style" },
        ...{ path: [name], value },
      }),
    ),
  ];
}
/** Tell every frame what to draw. A frame draws only what belongs to the version it shows. */
export function draw() {
  const state = getState();
  const { edit, mode, passing, opened, frame, instance, model } = state;
  const design = mode === "design";
  const session = getSession();
  // A frame can show the next version before Studio hears of it.
  const revisions = new Set([
    model.revision,
    edit.revision,
    edit.savedRevision,
    latestVersion(),
    ...dom.links.flatMap((link) => link?.mirror?.revision || []),
  ]);
  dom.links.forEach((link, index) => {
    if (!link) return;
    const start = frameStart(index);
    const plans = [...revisions].map((revision): Plan => {
      const names = (from: string, id: string) => nameIn(id, from, revision);
      return {
        revision,
        commands: [
          ...(revision === model.revision
            ? edit.overlay
            : session.overlayAt(revision)),
          ...local.commands.flatMap((c) => {
            const id = names(local.revision, c.id);
            return id ? [{ ...c, id }] : [];
          }),
        ].flatMap((c) => withStyles(c, revision)),
        ...(carried &&
          index === frame && {
            carried: {
              ids: carried.ids.map((id) => names(carried!.revision, id)),
              instance,
              to: carried.to.map(({ x, y }) => ({ x: x - start, y })),
              strays: strays(revision),
            },
          }),
        opened: design
          ? opened.ids.flatMap((id) => names(opened.revision, id) || [])
          : [],
      };
    });
    const preview = shownPreview(state, index);
    link.show({
      theme: themeNow(),
      design,
      passing,
      plans,
      props: preview?.props,
      situation: preview?.name,
    });
  });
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
/** Let elements follow the pointer while the others make room. IDs belong to `revision`. */
export function carry(
  ids: readonly string[],
  revision: string,
  to: { x: number; y: number }[],
  home?: Home,
) {
  carried = { ids, revision, to, home };
  draw();
}
