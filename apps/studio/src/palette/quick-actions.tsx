import { useEffect, useState } from "react";
import { insertAtSelection, insertTarget } from "../canvas/edits";
import { reloadFrames } from "../canvas/frames";
import { zoomTo, zoomToFit, zoomToSelection } from "../canvas/view";
import { Glyph } from "../icons";
import { selectionActions } from "../state/actions";
import { fitsRoot, refusalOfNew } from "../state/nesting";
import {
  canRedo,
  canUndo,
  getState,
  layersOf,
  nameOf,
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
import { search } from "./components";
import { Finder, type Finding } from "./finder";

function commands(): Finding[] {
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
    ["Show code", () => setPanel("bottom", { open: true, tab: "code" })],
    ["Open file…", () => setState({ dialog: "open" })],
    ["New screen…", () => setState({ dialog: "new" })],
    ["Keyboard shortcuts", () => setState({ dialog: "help" })],
  ];
  return [
    ...(design && state.selected ? selectionActions() : [])
      .flatMap((g) => g.items)
      .filter((item) => !item.disabled)
      .map(({ label, shortcut, run }) => ({
        key: label.replace(/\W+/g, "-"),
        label,
        detail: [shortcut ?? []].flat().join(" "),
        group: "Selection",
        run: () => run(undefined as never),
      })),
    ...view
      .filter(([, , enabled]) => enabled !== false)
      .map(([label, run]) => ({
        key: label.replace(/\W+/g, "-"),
        label,
        group: "Studio",
        run,
      })),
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
    .map(({ name, label }) => ({
      key: `insert-${name}`,
      label: `Insert ${label}`,
      icon: <Glyph name={name} />,
      group: "Insert",
      run: () => insertAtSelection(name),
    }));
}

/** Every command, component and screen in one list. */
export function QuickActions() {
  const open = useStudio((s) => s.dialog === "actions");
  const file = useStudio((s) => s.model.file);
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
          ...commands().filter((c) => has(c.label)),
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
