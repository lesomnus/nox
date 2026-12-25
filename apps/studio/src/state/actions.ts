import type { Layer } from "../../../../tooling/catalog";
import type { ActionMenuItem } from "@lesomnus/nox";
import {
  isLocked,
  isLoose,
  layerById,
  getState,
  restructure,
  wrapIn,
} from "./store";
import { componentOf, refusal } from "./nesting";
import { parentOf } from "./tree";

const mac =
  typeof navigator !== "undefined" && /Mac|iP/.test(navigator.platform);
export const mod = mac ? "⌘" : "Ctrl";

/** Whether a new container can take a layer's place and hold it. */
export function canWrap(layer: Layer, name: string) {
  const { layers } = getState().model;
  const parent = parentOf(layers, layer.id);
  const component = componentOf(name) as Layer["name"];
  const box: Layer = { ...layer, name: component, container: true, fields: [] };
  return (
    (!parent || !refusal(layers, parent, component)) &&
    !refusal([{ ...box, depth: 0 }], { ...box, depth: 0 }, layer.name)
  );
}
export const wrapSelection = (id: string, name = "Stack") => {
  const layer = layerById(getState(), id);
  if (layer && canWrap(layer, name)) return wrapIn(id, name);
};

/** What can be done to one layer, for menus. */
export function layerActions(layer: Layer): ActionMenuItem[] {
  const locked = isLocked(getState());
  const loose = isLoose(layer) && !locked;
  const wraps = (name: string) => !locked && canWrap(layer, name);
  return [
    {
      label: "Wrap in Stack",
      shortcut: ["Shift", "A"],
      disabled: !wraps("Stack"),
      run: () => void wrapSelection(layer.id, "Stack"),
    },
    {
      label: "Wrap in Row",
      disabled: !wraps("Stack"),
      run: () => void wrapSelection(layer.id, "nox.preset.row"),
    },
    {
      label: "Wrap in Box",
      disabled: !wraps("Box"),
      run: () => void wrapSelection(layer.id, "Box"),
    },
    {
      label: "Duplicate",
      shortcut: [mod, "D"],
      disabled: !loose,
      run: () => void restructure("duplicate", layer.id),
    },
    {
      label: "Delete",
      shortcut: ["Del"],
      disabled: !loose,
      danger: true,
      run: () => void restructure("remove", layer.id),
    },
  ];
}
