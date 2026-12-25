import type { ActionMenuGroup, ActionMenuItem } from "@lesomnus/nox";
import type { Layer } from "../../../../tooling/catalog";
import { shiftSelection } from "../canvas/edits";
import { stackAround } from "../canvas/around";
import { reveal, revealWhenShown } from "../canvas/view";
import { openable } from "../frame/protocol";
import { showCode } from "../code/reveal";
import { areSiblings, shiftCommands } from "./arrange";
import {
  copyAsTsx,
  copySelection,
  cutSelection,
  pasteFromMenu,
  writeClipboard,
} from "./clipboard";
import { canBecome, componentOf, fits, kindsFor, refusal } from "./nesting";
import {
  consented,
  duplicateLayers,
  getState,
  isLocked,
  isLoose,
  isRemovable,
  potentialLayers,
  layerById,
  notify,
  removeLayers,
  retagLayers,
  selectAll,
  startRename,
  toggleOpened,
  unwrapLayer,
  wrapLayers,
  type StudioState,
} from "./store";
import { childrenOf, outermost, parentOf } from "./tree";

const mac =
  typeof navigator !== "undefined" && /Mac|iP/.test(navigator.platform);
export const mod = mac ? "⌘" : "Ctrl";

const chosen = (state: StudioState = getState()) =>
  outermost(state.model.layers, state.selection).flatMap(
    (id) => layerById(state, id) ?? [],
  );
/** The same as they are after somebody agrees to change shared layers. The actions ask for it. */
const possible = () => {
  const ids = chosen().map((l) => l.id);
  return potentialLayers().filter((l) => ids.includes(l.id));
};

/** Whether a new container can take the place of some layers and hold them. */
export function canWrap(targets: readonly Layer[], name: string) {
  const layers = potentialLayers();
  if (!targets.length) return false;
  const parent = parentOf(layers, targets[0].id);
  if (
    targets.length > 1 &&
    !areSiblings(
      layers,
      targets.map((l) => l.id),
    )
  )
    return false;
  const component = componentOf(name) as Layer["name"];
  const box: Layer = {
    ...targets[0],
    name: component,
    container: true,
    fields: [],
    depth: 0,
  };
  return (
    (!parent || !refusal(layers, parent, component)) &&
    targets.every((l) => !refusal([box], box, l.name))
  );
}
/** Without a name, a Stack that leaves the layers where they are now. */
export function wrapSelection(name?: string) {
  const targets = possible();
  if (!canWrap(targets, name ?? "Stack")) return;
  const parent = parentOf(potentialLayers(), targets[0].id);
  return wrapLayers(
    targets.map((l) => l.id),
    name ?? "Stack",
    name ? undefined : stackAround(targets, parent),
  );
}
/** Type a name for the one layer that is selected. */
export function renameSelected() {
  const [layer, ...more] = chosen();
  if (!layer) return;
  if (more.length) return notify("Select one layer to rename it.");
  startRename(layer.id, true);
}
/** Whether the children of a container can take its place. */
export function canUnwrap(layer: Layer) {
  const layers = potentialLayers();
  const parent = parentOf(layers, layer.id);
  const children = childrenOf(layers, layer.id);
  if (!layer.container || !children.length) return false;
  if (children.some((c) => !isLoose(c))) return false;
  return parent
    ? isLoose(layer) && children.every((c) => fits(layers, parent, c.name))
    : children.length === 1;
}
export function unwrapSelection() {
  const [layer, ...more] = possible();
  if (layer && !more.length && canUnwrap(layer)) return unwrapLayer(layer.id);
}
/** Show a dialog, drawer or menu open while designing, and bring it into view. */
export function toggleShown(id: string) {
  toggleOpened(id);
  if (getState().opened.ids.includes(id)) revealWhenShown(id);
}
export function selectChildren() {
  const { layers } = getState().model;
  const ids = chosen().flatMap((l) =>
    childrenOf(layers, l.id).map((c) => c.id),
  );
  if (ids.length) selectAll(ids);
  return ids.length > 0;
}
export function selectParent() {
  const [layer] = chosen();
  const parent = layer && parentOf(getState().model.layers, layer.id);
  selectAll(parent ? [parent.id] : []);
  if (parent) reveal(parent.id);
}

/** What can be done to the selection, for menus and the quick actions. */
export function selectionActions(): ActionMenuGroup[] {
  const state = getState();
  const layers = potentialLayers();
  const targets = possible();
  // Somebody else has the file, so only what changes nothing is left.
  const locked = isLocked(state);
  const ids = targets.map((l) => l.id);
  const loose = !locked && targets.length > 0 && targets.every(isLoose);
  const removable = !locked && targets.length > 0 && targets.every(isRemovable);
  const [layer] = targets;
  const single = targets.length === 1;
  const movable = (by: 1 | -1) =>
    !locked && shiftCommands(layers, ids, by).length > 0;
  const wrap = (label: string, name?: string, shortcut?: string[]) => ({
    label: `Wrap in ${label}`,
    shortcut,
    disabled: locked || !canWrap(targets, name ?? "Stack"),
    run: () => void wrapSelection(name),
  });
  const change = (layer ? kindsFor(layer) : [])
    .filter(
      (name) =>
        !locked &&
        targets.length &&
        targets.every((l) => canBecome(layers, l, name)),
    )
    .map(
      (name): ActionMenuItem => ({
        label: `Change to ${name}`,
        run: () => void retagLayers(ids, name),
      }),
    );
  return [
    {
      label: "",
      items: [
        {
          label: "Copy",
          shortcut: [mod, "C"],
          disabled: !layer,
          run: () => void writeClipboard(copySelection()),
        },
        {
          label: "Cut",
          shortcut: [mod, "X"],
          disabled: !removable,
          run: () => void writeClipboard(cutSelection()),
        },
        {
          label: "Paste",
          shortcut: [mod, "V"],
          disabled: locked,
          run: () => void pasteFromMenu(),
        },
        {
          label: "Duplicate",
          shortcut: [mod, "D"],
          disabled: !loose,
          run: () => void duplicateLayers(ids),
        },
        {
          label: "Rename",
          shortcut: ["F2"],
          disabled: locked || !single,
          // After the menu gave the focus back.
          run: () => void setTimeout(renameSelected),
        },
        {
          label: "Delete",
          shortcut: ["Del"],
          disabled: !removable,
          danger: true,
          run: () => void removeLayers(ids),
        },
      ],
    },
    {
      label: "",
      items: [
        wrap("Stack", undefined, ["Shift", "A"]),
        wrap("Row", "nox.preset.row"),
        wrap("Box", "Box"),
        wrap("Grid", "Grid"),
        {
          label: "Unwrap",
          shortcut: [mod, "⌫"],
          disabled: locked || !single || !canUnwrap(layer),
          run: () => void unwrapSelection(),
        },
        ...change,
      ],
    },
    {
      label: "",
      items: [
        {
          label: "Move up",
          shortcut: [mod, "["],
          disabled: !movable(-1),
          run: () => void consented(ids, true, () => shiftSelection(-1)),
        },
        {
          label: "Move down",
          shortcut: [mod, "]"],
          disabled: !movable(1),
          run: () => void consented(ids, true, () => shiftSelection(1)),
        },
        {
          label: "Select parent",
          shortcut: ["Shift", "Enter"],
          disabled: !layer || !parentOf(layers, layer.id),
          run: selectParent,
        },
        {
          label: "Select children",
          shortcut: ["Enter"],
          disabled: !targets.some((l) => childrenOf(layers, l.id).length),
          run: selectChildren,
        },
        {
          label: "Bring into view",
          disabled: !layer,
          run: () => reveal(state.selected),
        },
        ...(single && openable.includes(layer.name)
          ? [
              {
                label: state.opened.ids.includes(layer.id)
                  ? "Stop showing while designing"
                  : "Show while designing",
                run: () => toggleShown(layer.id),
              },
            ]
          : []),
      ],
    },
    {
      label: "",
      items: [
        { label: "Copy as TSX", disabled: !layer, run: () => void copyAsTsx() },
        {
          label: "Go to source line",
          disabled: !single,
          run: () => showCode(layer.line),
        },
      ],
    },
  ];
}
