import type { ActionMenuItem } from "@lesomnus/nox";
import type { Layer } from "../../../../tooling/catalog";
import { shiftSelection } from "../canvas/edits";
import { stackAround } from "../canvas/around";
import { textFields } from "../canvas/pick";
import { reveal, revealWhenShown } from "../canvas/view";
import { isExpanded, openable } from "../frame/protocol";
import { openAsk } from "../agent/state";
import { showCode } from "../code/reveal";
import { areSiblings, runOf, shiftCommands } from "./arrange";
import {
  copyAsTsx,
  copySelection,
  cutSelection,
  pasteFromMenu,
  writeClipboard,
} from "./clipboard";
import { align } from "../canvas/align";
import { alignments, nameOfAlign } from "./align";
import { makeLink, whyNoLink } from "./link";
import {
  canBecome,
  componentOf,
  kindsFor,
  refusal,
  refusalOfComponent,
} from "./nesting";
import { usesNox } from "./app";
import {
  isAllHidden,
  isAllLocked,
  isDialog,
  isLockedLayer,
  toggleHidden,
  toggleLocked,
} from "./aside";
import { canExpose } from "./expose";
import {
  copyProperties,
  hasLook,
  hasSizeFor,
  pasteProperties,
} from "./properties";
import { editComponent, isEditable } from "./screens";
import {
  consented,
  duplicateLayers,
  getState,
  isStill,
  summaryOf,
  isLoose,
  isRemovable,
  potentialLayers,
  layerById,
  nameOfLayer,
  notify,
  onSelection,
  removeLayers,
  retagLayers,
  askComponent,
  askProperty,
  selectAll,
  selectNear,
  canRename,
  startRename,
  toggleOpened,
  unwrapLayer,
  whyFixed,
  wrapLayers,
  type StudioState,
} from "./store";
import { tableActions } from "./table";
import { childrenOf, outermost, parentOf, siblingsOf } from "./tree";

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
    targets.every((l) => !refusal([box], box, l, undefined, layers))
  );
}
/** What a group is made of: a Stack, or a plain element in an app that has no Nox. */
const groupName = () => (usesNox() ? "Stack" : "div");
/** Without a name, a Stack that leaves the layers where they are now, or a plain `div`. */
export function wrapSelection(name?: string) {
  const targets = possible();
  if (!name && !usesNox()) name = groupName();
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
/** Why the children of a container cannot take its place, or undefined if they can. */
export function whyWrapped(layer: Layer) {
  const layers = potentialLayers();
  const parent = parentOf(layers, layer.id);
  const children = childrenOf(layers, layer.id);
  if (!layer.container || !children.length)
    return "There is nothing in it that could take its place.";
  const fixed = children.find((c) => !isLoose(c));
  if (fixed) return whyFixed(fixed);
  if (!parent)
    return children.length === 1
      ? undefined
      : "A screen has one outermost layer, so this one stays while it holds several.";
  const { prop } = layer;
  if (prop === undefined && !isLoose(layer)) return whyFixed(layer);
  // The property holds several layers only together.
  if (prop !== undefined && layer.fragment && children.length > 1)
    return `The ${prop} of ${nameOfLayer(parent)} holds one element, so several layers need this around them.`;
  return children.map((c) => refusal(layers, parent, c, prop)).find(Boolean);
}
export function unwrapSelection() {
  const [layer, ...more] = possible();
  if (!layer) return;
  if (more.length) return notify("Select one container to unwrap it.");
  const problem = whyWrapped(layer);
  return problem ? notify(problem) : unwrapLayer(layer.id);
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
  if (ids.length === 1) selectNear(ids[0]);
  else if (ids.length) selectAll(ids);
  return ids.length > 0;
}
/** Selects everything next to the selection, or the outermost layers. */
export function selectSiblings() {
  if (getState().mode !== "design") return;
  onSelection(() => {
    const { model, selected } = getState();
    const { layers } = model;
    const all = selected
      ? siblingsOf(layers, selected)
      : layers.filter((l) => !l.depth);
    const others = all
      .map((l) => l.id)
      .filter((id) => id !== selected && !isLockedLayer(id));
    // The last one leads.
    selectAll(selected ? [...others, selected] : others);
  });
}

export function selectParent() {
  const [layer] = chosen();
  const parent = layer && parentOf(getState().model.layers, layer.id);
  if (parent) selectNear(parent.id);
  else selectAll([]);
  if (parent) reveal(parent.id);
}

/** Duplicates layers and goes to the copy, which can be further down than anybody sees. */
export async function duplicate(ids: readonly string[]) {
  if (!(await duplicateLayers(ids))) return;
  onSelection(() => {
    const { selected } = getState();
    if (selected) revealWhenShown(selected, true);
  });
}

export type Action = ActionMenuItem & {
  /** Why it does nothing now, which it says when somebody runs it. */
  problem?: string;
  /** Only for the quick actions, because a menu would get too long. */
  searched?: true;
};
const apart = "Select elements that are next to each other.";

/** What can be done to the selection, for menus and the quick actions. */
export function selectionActions(): { label: string; items: Action[] }[] {
  const state = getState();
  const layers = potentialLayers();
  const targets = possible();
  // Somebody else has the file, so only what changes nothing is left.
  const locked = isStill(state);
  const ids = targets.map((l) => l.id);
  const loose = !locked && targets.length > 0 && targets.every(isLoose);
  const removable = !locked && targets.length > 0 && targets.every(isRemovable);
  const [layer] = targets;
  const single = targets.length === 1;
  /** Why they cannot become a component. */
  const noComponent = runOf(layers, ids)
    ? layer && refusalOfComponent(layers, layer)
    : apart;
  const holds = targets.some((l) => childrenOf(layers, l.id).length > 0);
  const table = single ? tableActions(layers, layer.id) : [];
  const movable = (by: 1 | -1) =>
    !locked && shiftCommands(layers, ids, by).length > 0;
  const wrap = (label: string, name?: string, shortcut?: string[]) => ({
    label: `Wrap in ${label}`,
    shortcut,
    disabled: locked || !canWrap(targets, name ?? groupName()),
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
          label: "Copy properties",
          shortcut: [mod, "Alt", "C"],
          disabled: !layer,
          run: copyProperties,
        },
        {
          label: "Paste properties",
          shortcut: [mod, "Alt", "V"],
          disabled: locked || !layer || !hasLook(),
          run: () => void pasteProperties(),
        },
        // Most of the time a size is not a look, so it is there only where it can be meant.
        ...(!locked && hasSizeFor(targets)
          ? [
              {
                label: "Paste properties with size",
                run: () => void pasteProperties(true),
              },
            ]
          : []),
        {
          label: "Duplicate",
          shortcut: [mod, "D"],
          disabled: !loose,
          run: () => void duplicate(ids),
        },
        {
          label: "Rename",
          shortcut: ["F2"],
          disabled: locked || !single || !canRename(layer),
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
        {
          label: "Ask assistant…",
          shortcut: [mod, "K"],
          disabled: state.mode !== "design",
          run: () => openAsk(),
        },
      ],
    },
    ...(single && isEditable(layer)
      ? [
          {
            label: "",
            items: [
              {
                label: "Edit component",
                // Enter goes into what this use has of its own first.
                shortcut:
                  holds || textFields(layer.id).length ? undefined : ["Enter"],
                disabled: state.mode !== "design",
                run: () => void editComponent(layer.id),
              },
            ],
          },
        ]
      : []),
    ...(layer && !locked
      ? [
          {
            label: "",
            items: [
              noComponent === undefined
                ? {
                    label: "Create component…",
                    // After the menu gave the focus back.
                    run: () => void setTimeout(() => askComponent(ids)),
                  }
                : {
                    label: "Create component…",
                    problem: noComponent,
                    run: () => notify(noComponent),
                  },
              ...(single && !whyNoLink(layer)
                ? [{ label: "Make it a link", run: () => makeLink(layer.id) }]
                : []),
              ...(canExpose(layer) && single
                ? [
                    {
                      label: "Make a property…",
                      run: () => void setTimeout(() => askProperty(layer.id)),
                    },
                  ]
                : []),
            ],
          },
        ]
      : []),
    {
      label: "",
      items: [
        wrap(groupName(), undefined, ["Shift", "A"]),
        ...(usesNox()
          ? [
              wrap("Row", "nox.preset.row"),
              wrap("Box", "Box"),
              wrap("Grid", "Grid"),
            ]
          : [wrap("section", "section")]),
        {
          label: "Unwrap",
          shortcut: [mod, "⌫"],
          // One that has to stay says why.
          disabled:
            locked ||
            !single ||
            !layer.container ||
            !childrenOf(layers, layer.id).length,
          run: () => void unwrapSelection(),
        },
        ...change,
      ],
    },
    ...(single && !locked && table.length
      ? [{ label: "Table", items: table }]
      : []),
    {
      label: "",
      items: [
        {
          label: "Move up",
          shortcut: [mod, "["],
          disabled: !movable(-1),
          run: () =>
            void consented(ids, true, summaryOf("Move", ids), (ids) =>
              shiftSelection(-1, ids),
            ),
        },
        {
          label: "Move down",
          shortcut: [mod, "]"],
          disabled: !movable(1),
          run: () =>
            void consented(ids, true, summaryOf("Move", ids), (ids) =>
              shiftSelection(1, ids),
            ),
        },
        {
          label: "Select parent",
          shortcut: ["Shift", "Enter"],
          disabled: !layer || !parentOf(layers, layer.id),
          run: selectParent,
        },
        {
          label: "Select children",
          shortcut: holds ? ["Enter"] : undefined,
          disabled: !holds,
          run: selectChildren,
        },
        {
          label: "Bring into view",
          disabled: !layer,
          run: () => reveal(state.selected),
        },
        {
          label: isAllLocked(ids) && layer ? "Unlock" : "Lock on the canvas",
          shortcut: [mod, "Shift", "L"],
          disabled: !layer,
          run: () => toggleLocked(ids),
        },
        ...(single && isDialog(layer)
          ? []
          : [
              {
                label:
                  isAllHidden(ids) && layer
                    ? "Stop hiding"
                    : "Hide while designing",
                shortcut: [mod, "Shift", "H"],
                disabled: !layer,
                run: () => toggleHidden(ids),
              },
            ]),
        ...(single && openable.includes(layer.name) && !isExpanded(layer)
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
      items: alignments.map(({ keys, ...alignment }) => ({
        label: nameOfAlign(alignment),
        shortcut: keys,
        searched: true,
        disabled: locked || !layer,
        run: () => void align(alignment),
      })),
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

/** The same for a menu. What cannot be done now is disabled there, with the reason right below. */
export const menuActions = () =>
  selectionActions()
    .map(({ label, items }) => ({
      label,
      items: items.flatMap(
        ({ problem, searched, ...item }): ActionMenuItem[] =>
          searched
            ? []
            : problem
              ? [
                  { ...item, disabled: true },
                  {
                    label: problem,
                    className: "menu-reason",
                    disabled: true,
                    run: () => {},
                  },
                ]
              : [item],
      ),
    }))
    .filter(({ items }) => items.length > 0);
