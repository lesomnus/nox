import { paletteItem } from "../../../../tooling/catalog";
import { revealWhenShown } from "../canvas/view";
import { isForeign } from "./nesting";
import { emptySlots } from "./slots";
import { activeLayer, getState, insert, openFresh, subscribe } from "./store";
import { insertPart } from "./table";

/** Components that are closed until something opens them, so a new one would not be seen. */
const overlays = new Set(["Dialog", "Drawer", "CommentActions"]);
const PATIENCE_MS = 5000;

/** Where these go in a component that has a property for them. */
const homes: Readonly<Record<string, string>> = {
  CommentActions: "actions",
  CommentReactions: "reactions",
};
function homeIn(parent: string, component: string) {
  const layer = getState().model.layers.find((l) => l.id === parent);
  const slot = homes[component];
  return layer?.name === "Comment" &&
    !isForeign(layer) &&
    emptySlots(layer).some((f) => f.name === slot)
    ? slot
    : undefined;
}

/** Adds a component and selects it. A dialog or a drawer is shown for as long as it is selected. */
export async function insertShown(
  parent: string,
  name: string,
  index?: number,
  slot?: string,
) {
  const part = slot ? undefined : insertPart(parent, name, index);
  if (part !== undefined) return !!(await part);
  const component = paletteItem(name)?.component ?? name;
  if (index === undefined) slot ??= homeIn(parent, component);
  const before = getState().model.revision;
  const done = await insert(parent, name, index, slot);
  if (!done || !overlays.has(component)) return done;
  // The canvas shows the new version a moment after it is saved.
  const show = () => {
    const state = getState();
    const layer = activeLayer(state);
    if (state.model.revision === before || layer?.name !== component)
      return false;
    openFresh(layer.id);
    revealWhenShown(layer.id);
    return true;
  };
  if (show()) return done;
  const stop = subscribe(() => {
    if (!show()) return;
    clearTimeout(timer);
    stop();
  });
  const timer = setTimeout(stop, PATIENCE_MS);
  return done;
}
