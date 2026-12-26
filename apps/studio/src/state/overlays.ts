import { paletteItem } from "../../../../tooling/catalog";
import { toggleShown } from "./actions";
import { activeLayer, getState, insert, subscribe } from "./store";
import { insertPart } from "./table";

/** Components that are closed until something opens them, so a new one would not be seen. */
const overlays = new Set(["Dialog", "Drawer"]);
const PATIENCE_MS = 5000;

/** Adds a component and selects it. A dialog or a drawer is shown while designing. */
export async function insertShown(
  parent: string,
  name: string,
  index?: number,
  slot?: string,
) {
  const part = slot ? undefined : insertPart(parent, name, index);
  if (part !== undefined) return !!(await part);
  const component = paletteItem(name)?.component ?? name;
  const before = getState().model.revision;
  const done = await insert(parent, name, index, slot);
  if (!done || !overlays.has(component)) return done;
  // The canvas shows the new version a moment after it is saved.
  const show = () => {
    const state = getState();
    const layer = activeLayer(state);
    if (state.model.revision === before || layer?.name !== component)
      return false;
    if (!state.opened.ids.includes(layer.id)) toggleShown(layer.id);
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
