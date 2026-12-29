import { useEffect, useState } from "react";
import type { ActionMenuGroup } from "@lesomnus/nox";
import { showAssistant } from "../agent/state";
import { panelsIn } from "../panels/registry";
import { showPanel } from "../panels/slot";
import { pasteFromMenu } from "../state/clipboard";
import { presets } from "../toolbar/frame-width";
import { useThemeGroups } from "../toolbar/theme-menu";
import {
  insertAtSelection,
  insertTarget,
  insertText,
  pickTool,
} from "../canvas/edits";
import { reloadFrames } from "../canvas/frames";
import { zoomStep, zoomTo, zoomToFit, zoomToSelection } from "../canvas/view";
import { Glyph } from "../icons";
import { selectionActions, selectSiblings } from "../state/actions";
import { notExposable } from "../state/expose";
import { usesNox } from "../state/app";
import { clearGuides, guidesShown, hasGuides } from "../state/guides";
import { fitsRoot, refusalOfNew } from "../state/nesting";
import {
  activeLayer,
  canRedo,
  canUndo,
  getState,
  isStill,
  mayEdit,
  layersOf,
  nameOf,
  openInsert,
  redo,
  setMode,
  setPanel,
  setState,
  undo,
  useStudio,
} from "../state/store";
import { goToScreen, recentFiles } from "../state/screens";
import { pathTo } from "../state/tree";
import { toggleCompare } from "../toolbar/frame-width";
import { toggleCompareStates } from "../toolbar/state-menu";
import { showPreview, statesOf } from "../state/preview-states";
import { addsNox, search } from "./components";
import { Finder, type Finding } from "./finder";

/** The menus of the toolbar say in their heading what their entries are about. */
const inMenu = (group: ActionMenuGroup): Finding[] =>
  group.items
    .filter((item) => !item.disabled)
    .map(({ label, run }) => ({
      key: `${group.label} ${label}`.replace(/\W+/g, "-"),
      label: `${group.label}: ${label}`,
      group: "Studio",
      run: () => run(undefined as never),
    }));
function commands(menus: readonly ActionMenuGroup[]): Finding[] {
  const state = getState();
  const design = state.mode === "design";
  const view: [string, () => unknown, boolean?][] = [
    [
      design ? "Preview the running screen" : "Back to Design",
      () => setMode(design ? "preview" : "design"),
    ],
    ["Undo", undo, canUndo(state)],
    ["Redo", redo, canRedo(state)],
    ["Zoom to fit all", zoomToFit],
    ["Zoom to selection", zoomToSelection, !!state.selected],
    ["Zoom to 100%", () => zoomTo(1)],
    ["Zoom in", () => zoomStep(1)],
    ["Zoom out", () => zoomStep(-1)],
    ...presets.map((width): [string, () => unknown] => [
      `Frame width: ${width} px`,
      () => setState({ frameWidth: width }),
    ]),
    [
      state.frames.length > 1 && !state.frameStates
        ? "Show one frame"
        : "Compare widths",
      toggleCompare,
    ],
    [state.frames.length > 1 ? "Reload frames" : "Reload frame", reloadFrames],
    ["Edit preview states", () => setState({ dialog: "states" })],
    ...statesOf(state).map(({ name }): [string, () => unknown] => [
      `Preview state: ${name}`,
      () => showPreview(name),
    ]),
    [
      state.frameStates ? "Show one preview state" : "Compare preview states",
      toggleCompareStates,
      !!statesOf(state).length,
    ],
    [
      state.rulers ? "Hide rulers" : "Show rulers",
      () => setState({ rulers: !state.rulers }),
    ],
    [
      state.bare ? "Show the interface" : "Hide the interface",
      () => setState({ bare: !state.bare }),
    ],
    ...(["left", "right"] as const).map((side): [string, () => unknown] => {
      const open =
        state.panels[side].open ||
        (side === "right" && state.panels.aside.open);
      return [
        `${open ? "Hide" : "Show"} the ${side} panel`,
        () => {
          setPanel(side, { open: !open });
          if (side === "right") setPanel("aside", { open: false });
        },
      ];
    }),
    ...panelsIn("bottom").map(({ id, title }): [string, () => unknown] => {
      const { open, tab } = state.panels.bottom;
      const shown = open && tab === id;
      return [
        `${shown ? "Hide" : "Show"} ${title.toLowerCase()}`,
        () => setPanel("bottom", { open: !shown, tab: id }),
      ];
    }),
    ...(["left", "right"] as const).flatMap((slot) =>
      panelsIn(slot).map(({ id, title }): [string, () => unknown, boolean] => [
        `Show ${title.toLowerCase()}`,
        () => showPanel({ id, slot }),
        design,
      ]),
    ),
    ["Ask the assistant", showAssistant],
    ["Insert a component…", () => openInsert(), design],
    ["Insert a text and type", insertText, design],
    [
      usesNox() ? "Draw a Stack" : "Draw a column",
      () => mayEdit() && pickTool("Stack"),
      design,
    ],
    [
      usesNox() ? "Draw a Box" : "Draw a div",
      () => mayEdit() && pickTool("Box"),
      design,
    ],
    ["Select all siblings", selectSiblings, design],
    // With a selection it is among the actions for that.
    ["Paste", pasteFromMenu, design && !state.selected && !isStill(state)],
    ["Clear guides", clearGuides, guidesShown(state) && hasGuides()],
    ["Open file…", () => setState({ dialog: "open" })],
    ["New screen…", () => setState({ dialog: "new" })],
    ["Keyboard shortcuts", () => setState({ dialog: "help" })],
  ];
  // A menu leaves it out where it cannot be. Somebody who looks for it by name should learn why.
  const layer = design ? activeLayer(state) : undefined;
  const reason = layer && notExposable(layer, state);
  return [
    ...(design && state.selected ? selectionActions() : [])
      .flatMap((g) => g.items)
      .filter((item) => !item.disabled)
      .map(({ label, shortcut, problem, run }) => ({
        key: label.replace(/\W+/g, "-"),
        label,
        detail: [shortcut ?? []].flat().join(" "),
        group: "Selection",
        problem,
        run: () => run(undefined as never),
      })),
    ...(reason
      ? [
          {
            key: "Make-a-property-",
            label: "Make a property…",
            group: "Selection",
            problem: reason,
            run: () => {},
          },
        ]
      : []),
    ...view
      .filter(([, , enabled]) => enabled !== false)
      .map(([label, run]) => ({
        key: label.replace(/\W+/g, "-"),
        label,
        group: "Studio",
        run,
      })),
    ...menus.flatMap(inMenu),
  ];
}
function inserts(query: string): Finding[] {
  if (getState().mode !== "design") return [];
  const layers = layersOf(getState());
  const target = insertTarget();
  const around = target ? pathTo(layers, target.id) : [];
  return search(query)
    .filter(
      ({ name }) =>
        fitsRoot(layers, name) ||
        around.some((l) => !refusalOfNew(layers, l, name)),
    )
    .map((item) => ({ ...item, detail: addsNox(item) }))
    .map(({ name, label, detail }) => ({
      key: `insert-${name}`,
      label: `Insert ${label}`,
      detail,
      icon: <Glyph name={name} />,
      group: "Insert",
      run: () => insertAtSelection(name),
    }));
}

/** Every command, component and screen in one list. */
export function QuickActions() {
  const open = useStudio((s) => s.dialog === "actions");
  const file = useStudio((s) => s.model.file);
  const themes = useThemeGroups();
  const [screens, setScreens] = useState<string[]>([]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch("/__nox/screens")
      .then((response) => response.json())
      .then(
        ({ screens }: { screens: string[] }) => active && setScreens(screens),
      )
      .catch(() => {});
    return () => void (active = false);
  }, [open]);
  return (
    <Finder
      open={open}
      title="Quick actions"
      label="Find an action"
      list="Actions"
      placeholder="Wrap, insert button, open…"
      empty="Nothing matches."
      onClose={() => setState({ dialog: undefined })}
      find={(query) => {
        const words = query.trim().toLowerCase().split(/\s+/);
        const has = (text: string) =>
          words.every((w) => text.toLowerCase().includes(w));
        const files = [...new Set([...screens, ...recentFiles()])];
        return [
          ...commands(themes).filter((c) => has(c.label)),
          // The verb is part of what people type.
          ...inserts(query.replace(/^\s*(insert|add)\s*/i, "")),
          ...files
            .filter((path) => path !== file && has(`open ${path}`))
            .map((path) => ({
              key: path.replace(/\W+/g, "-"),
              label: `Open ${nameOf(path)}`,
              icon: <Glyph name="frame" />,
              detail: path,
              group: "Screens",
              run: () => goToScreen(path),
            })),
        ];
      }}
    />
  );
}
