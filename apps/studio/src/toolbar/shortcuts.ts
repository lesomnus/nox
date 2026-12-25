import { toggleAssistant } from "../agent/state";
import { gestureActive } from "../canvas/gesture";
import { nudge } from "../canvas/edits";
import { dom } from "../canvas/dom";
import {
  reveal,
  zoomStep,
  zoomTo,
  zoomToFit,
  zoomToSelection,
} from "../canvas/view";
import {
  activeLayer,
  getState,
  isLocked,
  layersOf,
  redo,
  restructure,
  select,
  setMode,
  setPanel,
  setState,
  undo,
} from "../state/store";
import { mod, wrapSelection } from "../state/actions";
import { childrenOf, parentOf, siblingsOf } from "../state/tree";

export function isTextField(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLInputElement)
    return !["checkbox", "radio", "range", "button"].includes(target.type);
  return (
    target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
  );
}

export { mod };
/** Shown in the help dialog. Keep next to the handlers below. */
export const shortcuts: { group: string; keys: [string[], string][] }[] = [
  {
    group: "Tools",
    keys: [
      [["V"], "Design"],
      [["P"], "Preview the running screen"],
      [[mod, "E"], "Switch between Design and Preview"],
      [["/"], "Insert a component"],
      [["C"], "Show or hide code"],
      [["H"], "Show or hide history"],
      [[mod, "J"], "Ask the assistant"],
      [[mod, "O"], "Open a file"],
      [[mod, "Z"], "Undo"],
      [[mod, "Shift", "Z"], "Redo"],
    ],
  },
  {
    group: "View",
    keys: [
      [["Scroll"], "Pan"],
      [["Space", "Drag"], "Pan"],
      [[mod, "Scroll"], "Zoom at the pointer"],
      [[mod, "0"], "Zoom to 100%"],
      [["Shift", "1"], "Zoom to fit"],
      [["Shift", "2"], "Zoom to selection"],
    ],
  },
  {
    group: "Selection",
    keys: [
      [["Double-click"], "Go inside, or edit text"],
      [[mod, "Click"], "Select the innermost element"],
      [["Enter"], "Select the first child"],
      [["Esc"], "Select the parent"],
      [["Tab"], "Next sibling"],
      [["Shift", "Tab"], "Previous sibling"],
      [["Alt", "Hover"], "Measure distances"],
      [["Alt", "Click"], "Use the app without leaving Design"],
    ],
  },
  {
    group: "Edit",
    keys: [
      [["Arrows"], "Reorder among siblings"],
      [["Alt", "↑ ↓"], "Reorder in Layers"],
      [["Drag"], "Reorder, or move to another container"],
      [["Shift", "A"], "Wrap in a Stack"],
      [[mod, "D"], "Duplicate"],
      [["Del"], "Delete"],
      [["↑ ↓"], "Change a number by 1"],
      [["Shift", "↑ ↓"], "Change a number by 10"],
      [["Esc"], "Cancel a drag or an edit"],
    ],
  },
];

const step = (by: 1 | -1) => {
  const { model, selected } = getState();
  const siblings = siblingsOf(model.layers, selected);
  const index = siblings.findIndex((l) => l.id === selected);
  const next = siblings[(index + by + siblings.length) % siblings.length];
  if (next) select(next.id);
};

/** Window-level shortcuts. Fields, menus and the running app keep their keys. */
export function handleShortcut(e: KeyboardEvent) {
  const target = e.target as HTMLElement;
  const state = getState();
  const command = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (e.defaultPrevented || gestureActive() || state.dialog) return;
  if (command && key === "e") {
    e.preventDefault();
    setMode(state.mode === "design" ? "preview" : "design");
    return;
  }
  if (command && key === "j") {
    e.preventDefault();
    toggleAssistant();
    return;
  }
  if (command && key === "o") {
    e.preventDefault();
    setState({ dialog: "open" });
    return;
  }
  if (dom.art?.contains(target)) return;
  // A property field that is not being edited has nothing of its own to undo.
  const idle =
    target.dataset?.idle === "true" && command && (key === "z" || key === "y");
  if (isTextField(target) && !idle) return;
  if (target.closest?.("[role=menu],[role=listbox],dialog")) return;
  const run = (action: () => unknown) => {
    e.preventDefault();
    void action();
  };
  if (command) {
    if (key === "z") return run(e.shiftKey ? redo : undo);
    if (key === "y") return run(redo);
    if (key === "0") return run(() => zoomTo(1));
    if (key === "=" || key === "+") return run(() => zoomStep(1));
    if (key === "-") return run(() => zoomStep(-1));
    if (key === "d" && state.selected)
      return run(() => restructure("duplicate", state.selected));
    return;
  }
  if (e.shiftKey && e.code === "Digit1") return run(zoomToFit);
  if (e.shiftKey && e.code === "Digit2") return run(zoomToSelection);
  if (e.altKey) return;
  if (key === "?") return run(() => setState({ dialog: "help" }));
  if (key === "v") return run(() => setMode("design"));
  if (key === "p") return run(() => setMode("preview"));
  const docked = { c: "code", h: "history" }[key];
  if (docked) {
    const { open, tab } = state.panels.bottom;
    return run(() =>
      setPanel("bottom", { open: !(open && tab === docked), tab: docked }),
    );
  }
  if (state.mode !== "design") return;
  if (key === "/" && !isLocked(state))
    return run(() => setState({ dialog: "insert" }));
  if (e.shiftKey && key === "a" && state.selected)
    return run(() => wrapSelection(state.selected));

  // The remaining keys act on the selection while the canvas has focus.
  const onCanvas =
    target === document.body ||
    (dom.viewport?.contains(target) &&
      !target.closest(".frame-label,.frame-edge"));
  const layer = activeLayer(state);
  if (!onCanvas || !layer) return;
  const layers = layersOf(state);
  const choose = (id = "") => {
    select(id);
    reveal(id);
  };
  switch (e.key) {
    case "Escape":
      return run(() => choose(parentOf(layers, layer.id)?.id));
    case "Enter": {
      const next = e.shiftKey
        ? parentOf(layers, layer.id)
        : childrenOf(layers, layer.id)[0];
      const content = layer.fields.find((f) => f.name === "content");
      if (next) return run(() => choose(next.id));
      if (content && !content.locked && !isLocked(state))
        return run(() => setState({ editing: layer.id }));
      return;
    }
    case "Tab":
      return run(() => step(e.shiftKey ? -1 : 1));
    case "ArrowLeft":
      return run(() => nudge(layer, -1, 0, e.shiftKey));
    case "ArrowRight":
      return run(() => nudge(layer, 1, 0, e.shiftKey));
    case "ArrowUp":
      return run(() => nudge(layer, 0, -1, e.shiftKey));
    case "ArrowDown":
      return run(() => nudge(layer, 0, 1, e.shiftKey));
    case "Delete":
    case "Backspace":
      return run(() => restructure("remove", layer.id));
  }
}
