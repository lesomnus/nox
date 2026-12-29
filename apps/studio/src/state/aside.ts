import type { Layer } from "../../../../tooling/catalog";
import { isExpanded } from "../frame/protocol";
import { load, save } from "./persist";
import {
  getSession,
  getState,
  isSelected,
  layerById,
  nameOfLayer,
  notify,
  placeNow,
  setState,
  toggleOpened,
} from "./store";
import { followLayer, indexOf, outermost, subtreeEnd } from "./tree";

/*
 * Layers that are out of the way while designing. A locked one lets clicks on the canvas through, and
 * a hidden one is not drawn there. The file says nothing of it, and Preview shows the screen as it is.
 */

/** IDs belong to `revision`, like everywhere. */
type Aside = {
  place: string;
  revision: string;
  layers: readonly Layer[];
  locked: readonly string[];
  hidden: readonly string[];
  /** Layers that were deleted meanwhile. Undo brings them back, and then they are the same again. */
  gone: readonly Gone[];
};
/** The ID is from the last version that had the layer. */
type Gone = { list: "locked" | "hidden"; id: string; revision: string };
/** Nobody takes back more than that. */
const MOST_GONE = 100;
/** How a layer is found again in a file that changed while Studio was closed. */
type Kept = { id: string; name: string; opening: string };
type Saved = {
  revision: string;
  locked: Kept[];
  hidden: Kept[];
  gone?: readonly Gone[];
};
const isGone = (value: unknown): value is Gone => {
  const { list, id, revision } = (value ?? {}) as Partial<Gone>;
  return (
    (list === "locked" || list === "hidden") &&
    typeof id === "string" &&
    typeof revision === "string"
  );
};

const keyOf = (place: string) => `aside:${place}`;
const keep =
  (layers: readonly Layer[]) =>
  (id: string): Kept[] => {
    const layer = layers[indexOf(layers, id)];
    return layer
      ? [{ id, name: layer.name, opening: layer.opening.slice(0, 200) }]
      : [];
  };
const isKept = (value: unknown): value is Kept =>
  !!value &&
  typeof value === "object" &&
  ["id", "name", "opening"].every(
    (key) => typeof (value as Record<string, unknown>)[key] === "string",
  );
/** The layer that something was kept for, or nothing if several could be it. */
export function found(
  layers: readonly Layer[],
  kept: unknown,
  same: boolean,
): string[] {
  if (!isKept(kept)) return [];
  const { id, name, opening } = kept;
  const at = layers[indexOf(layers, id)];
  if (same) return at ? [id] : [];
  const alike = layers.filter(
    (l) => l.name === name && l.opening.slice(0, 200) === opening,
  );
  if (alike.length === 1) return [alike[0].id];
  return at && alike.includes(at) ? [id] : [];
}
function restored(
  place: string,
  layers: readonly Layer[],
  revision: string,
): Aside {
  const saved = load<Saved>(keyOf(place));
  const read = (list: unknown) =>
    Array.isArray(list)
      ? list.flatMap((k) => found(layers, k, saved.revision === revision))
      : [];
  const [locked, hidden] = [read(saved.locked), read(saved.hidden)];
  const gone = Array.isArray(saved.gone) ? saved.gone.filter(isGone) : [];
  return { place, revision, layers, locked, hidden, gone };
}
/** Follows a list to another version. What is not there is gone, and what was gone can be back. */
export function carried(
  aside: Pick<Aside, "revision" | "locked" | "hidden" | "gone">,
  revision: string,
  /** The ID that a layer of an earlier version has now, or nothing without the layer. */
  now: (id: string, from: string) => string,
) {
  const gone: Gone[] = [];
  const lists = { locked: [] as string[], hidden: [] as string[] };
  for (const list of ["locked", "hidden"] as const) {
    for (const id of aside[list]) {
      const next = now(id, aside.revision);
      if (next) lists[list].push(next);
      else gone.push({ list, id, revision: aside.revision });
    }
  }
  // The same text has the same layers.
  const back = aside.gone.filter((g) => g.revision === revision);
  for (const { list, id } of back)
    if (!lists[list].includes(id)) lists[list].push(id);
  return {
    ...lists,
    gone: [...aside.gone.filter((g) => !back.includes(g)), ...gone].slice(
      -MOST_GONE,
    ),
  };
}
let aside: Aside | undefined;
/** Brings the IDs to the version on the canvas. */
function now(): Aside {
  const state = getState();
  const { layers, revision } = state.model;
  const place = placeNow(state);
  if (aside?.place !== place)
    return (aside = restored(place, layers, revision));
  if (aside.revision === revision) return aside;
  const { layers: from, locked, hidden, gone } = aside;
  const session = getSession();
  const known = session.connects(aside.revision, revision);
  const next = carried(
    aside,
    revision,
    (id, before) =>
      (known
        ? session.resolve(id, before, revision)
        : followLayer(from, layers, id)) || "",
  );
  aside = { place, revision, layers, ...next };
  if (locked.length || hidden.length || gone.length) write(aside);
  return aside;
}
const write = ({ place, revision, layers, locked, hidden, gone }: Aside) =>
  save(keyOf(place), {
    revision,
    locked: locked.flatMap(keep(layers)),
    hidden: hidden.flatMap(keep(layers)),
    gone,
  } satisfies Saved);

/** The layers that are hidden, and the version that their IDs are from. */
export const hiddenNow = () => now();

const sets = new WeakMap<readonly string[], ReadonlySet<string>>();
/** These layers and all that is in them. */
function within(ids: readonly string[], layers: readonly Layer[]) {
  let all = sets.get(ids);
  if (!all) {
    const found = ids.flatMap((id) => {
      const at = indexOf(layers, id);
      return at < 0
        ? []
        : layers.slice(at, subtreeEnd(layers, at)).map((l) => l.id);
    });
    sets.set(ids, (all = new Set(found)));
  }
  return all;
}
/** Whether clicks on the canvas go through a layer, because it or one around it is locked. */
export const isLockedLayer = (id: string) => {
  const { locked, layers } = now();
  return locked.length > 0 && within(locked, layers).has(id);
};
/** Whether the canvas leaves a layer out while designing. */
export const isHiddenLayer = (id: string) => {
  const { hidden, layers } = now();
  return hidden.length > 0 && within(hidden, layers).has(id);
};
/** Whether somebody locked or hid this layer itself, and not one around it. */
export const isLockedItself = (id: string) => now().locked.includes(id);
export const isHiddenItself = (id: string) => now().hidden.includes(id);

function change(patch: Partial<Pick<Aside, "locked" | "hidden">>) {
  aside = { ...now(), ...patch };
  write(aside);
  // Everything that draws a layer listens to the state.
  setState({});
}
/** All of them get it, unless all have it already, as in Figma. */
const toggled = (list: readonly string[], ids: readonly string[]) =>
  ids.every((id) => list.includes(id))
    ? list.filter((id) => !ids.includes(id))
    : [...new Set([...list, ...ids])];

const said = (ids: readonly string[]) => {
  const layer = layerById(getState(), ids[0]);
  return ids.length > 1
    ? `${ids.length} layers`
    : layer
      ? nameOfLayer(layer)
      : "";
};
export function toggleLocked(ids: readonly string[] = getState().selection) {
  if (!ids.length) return;
  const locked = toggled(now().locked, ids);
  const on = locked.includes(ids[0]);
  change({ locked });
  notify(
    on
      ? `Locked ${said(ids)}. Clicks on the canvas go through, and Layers still selects ${ids.length > 1 ? "them" : "it"}.`
      : `Unlocked ${said(ids)}.`,
  );
}

/** What nobody sees until it is shown while designing, which Studio had before it could hide. */
export const isDialog = (layer: Layer) =>
  (layer.name === "Dialog" || layer.name === "Drawer") && !isExpanded(layer);
/** Whether the canvas shows nothing of a layer, for a reason of its own. */
const isOut = (id: string) => {
  const layer = layerById(getState(), id);
  return layer && isDialog(layer)
    ? !getState().opened.ids.includes(id)
    : isHiddenItself(id);
};
export const isAllHidden = (ids: readonly string[]) => ids.every(isOut);
export const isAllLocked = (ids: readonly string[]) =>
  ids.every(isLockedItself);

/** A dialog opens and closes here, because hiding a closed one would do nothing. */
export function toggleHidden(ids: readonly string[] = getState().selection) {
  if (!ids.length) return;
  const hide = !isAllHidden(ids);
  const layers = ids.flatMap((id) => layerById(getState(), id) ?? []);
  const plain = layers.filter((l) => !isDialog(l)).map((l) => l.id);
  for (const { id } of layers.filter(isDialog))
    if (isOut(id) !== hide) toggleOpened(id);
  const { hidden } = now();
  const others = hidden.filter((id) => !plain.includes(id));
  change({ hidden: hide ? [...others, ...plain] : others });
  notify(
    hide
      ? `Hid ${said(ids)} while designing. The file and Preview keep ${ids.length > 1 ? "them" : "it"}.`
      : `${said(ids)} ${ids.length > 1 ? "are" : "is"} shown again.`,
  );
}
/** The shortcut and the buttons in Layers mean the whole selection if the layer is in it. */
export const withSelection = (id: string) =>
  isSelected(id)
    ? outermost(getState().model.layers, getState().selection)
    : [id];

/** Why a layer does not follow the arrow keys. */
export const whyHeld = (ids: readonly string[]) => {
  const layer = layerById(getState(), ids.find(isLockedLayer) ?? "");
  return (
    layer &&
    (isLockedItself(layer.id)
      ? `${nameOfLayer(layer)} is locked. Unlock it to move it on the canvas.`
      : `${nameOfLayer(layer)} is in a locked layer. Unlock that to move it on the canvas.`)
  );
};
