import { isTextField, reservedKey, typesText } from "../frame/keys";
import { openAsk, toggleAssistant } from "../agent/state";
import { gestureActive } from "../canvas/gesture";
import { insertText, nudge, pickTool, shiftSelection } from "../canvas/edits";
import { dom, inScreen } from "../canvas/dom";
import { enterSelection } from "../canvas/pick";
import { zoomStep, zoomTo, zoomToFit, zoomToSelection } from "../canvas/view";
import {
  activeLayer,
  getState,
  mayEdit,
  onSelection,
  notify,
  openInsert,
  redo,
  removeLayers,
  selectNear,
  selectionArrives,
  isInside,
  setMode,
  setPanel,
  setState,
  undo,
} from "../state/store";
import {
  duplicate,
  mod,
  renameSelected,
  selectParent,
  selectSiblings,
  unwrapSelection,
  wrapSelection,
} from "../state/actions";
import { alignments, nameOfAlign } from "../state/align";
import { isLockedLayer } from "../state/aside";
import { typeOpacity } from "../state/opacity";
import { copySelection, cutSelection, paste } from "../state/clipboard";
import { chordAction } from "./chords";
import {
  fieldTaken,
  forgetField,
  meantForText,
  watchFields,
  watchReload,
} from "../state/guard";
import { dropText, selectText, textSelected } from "../state/quotes";
import { leaveComponent } from "../state/screens";
import { parentOf, siblingsOf } from "../state/tree";

export { mod };
/** Shown in the help dialog. Keep next to the handlers below. */
export const shortcuts: { group: string; keys: [string[], string][] }[] = [
  {
    group: "Tools",
    keys: [
      [["V"], "Design, unless the app has the keyboard"],
      [["P"], "Preview the running screen"],
      [[mod, "E"], "Switch between Design and Preview, also inside the app"],
      [["T"], "Insert a text and type"],
      [["F"], "Draw a Stack, or a div without Nox"],
      [["R"], "Draw a Box, or a div without Nox"],
      [["/"], "Insert a component"],
      [[mod, "/"], "Find any command, component or screen"],
      [["C"], "Show or hide code"],
      [["H"], "Show or hide history"],
      [[mod, "J"], "Ask the assistant"],
      [[mod, "K"], "Ask about the selection, next to it"],
      [[mod, "O"], "Open a file"],
      [[mod, "Z"], "Undo"],
      [[mod, "Shift", "Z"], "Redo"],
      [[mod, "Y"], "Redo"],
      [["?"], "Show this list"],
    ],
  },
  {
    group: "View",
    keys: [
      [["Scroll"], "Pan"],
      [["Shift", "Scroll"], "Pan sideways"],
      [["Space", "Drag"], "Pan"],
      [["Middle button", "Drag"], "Pan"],
      [[mod, "Scroll"], "Zoom at the pointer"],
      [[mod, "="], "Zoom in"],
      [[mod, "-"], "Zoom out"],
      [[mod, "0"], "Zoom to 100%"],
      [["Shift", "1"], "Zoom to fit"],
      [["Shift", "2"], "Zoom to selection"],
      [["Shift", "R"], "Show or hide rulers"],
      [[mod, "\\"], "Show or hide the interface"],
    ],
  },
  {
    group: "Selection",
    keys: [
      [["Double-click"], "Go inside, or edit text"],
      [[mod, "Click"], "Select the innermost element"],
      [["Shift", "Click"], "Add to the selection, or take out"],
      [["Drag on empty canvas"], "Select everything in an area"],
      [[mod, "A"], "Select all siblings"],
      [["Enter"], "Select the children, edit text or open the component"],
      [["↑ ↓"], "Previous or next row in Layers"],
      [["← →"], "Close or open a row in Layers"],
      [["Shift", "Enter"], "Select the parent"],
      [["Esc"], "Select the parent, or leave an open component"],
      [["Tab"], "Next sibling, and after the last one the next control"],
      [["Shift", "Tab"], "Previous sibling"],
      [["Alt", "Hover"], "Measure distances"],
      [[mod, "Alt", "Click"], "Use the app without leaving Design"],
    ],
  },
  {
    group: "Edit",
    keys: [
      [["Arrows"], "Reorder among siblings, or offset a LayerItem"],
      [["Shift", "Arrows"], "Offset a LayerItem by 10"],
      [[mod, "[ ]"], "Move towards the start or the end"],
      [["Alt", "↑ ↓"], "Reorder in Layers"],
      [
        ["Drag"],
        "Reorder, or hold still over a container for a second to go inside",
      ],
      [[mod, "Drag"], "Move into a container at once"],
      [["Alt", "Drag"], "Drag a copy of the selection"],
      [[mod, "Drag"], "Resize or space without snapping"],
      [["Shift", "Drag"], "Turn dragged spacing into a token"],
      [["Shift", "Drag"], "Keep the proportions while you resize or draw"],
      [["Shift", "A"], "Wrap in a Stack, or a div without Nox"],
      [[mod, "G"], "Group in a Stack, or a div without Nox"],
      [[mod, "Shift", "G"], "Ungroup"],
      [[mod, "⌫"], "Unwrap a container"],
      [[mod, "C / X / V"], "Copy, cut and paste"],
      [[mod, "Alt", "C"], "Copy the properties of a layer"],
      [[mod, "Alt", "V"], "Paste them on the selection"],
      ...alignments.map(({ keys, ...alignment }): [string[], string] => [
        keys,
        nameOfAlign(alignment),
      ]),
      [["0 – 9"], "Opacity: 5 is 50%, 0 is 100%, 2 and 5 are 25%"],
      [[mod, "Shift", "L"], "Lock on the canvas, or unlock"],
      [[mod, "Shift", "H"], "Hide while designing, or show"],
      [[mod, "D"], "Duplicate"],
      [["F2"], "Rename"],
      [[mod, "R"], "Rename"],
      [["Del"], "Delete"],
      [["⌫"], "Delete"],
      [["↑ ↓"], "Change a number by 1"],
      [["Shift", "↑ ↓"], "Change a number by 10"],
      [["→ ←"], "Go from the end of a field to its buttons, and back"],
      [["Enter / Esc"], "Finish typing on the canvas, which saves the text"],
      [["Esc"], "Cancel a drag, or what was typed in a field"],
    ],
  },
];

/** Returns false at the last sibling, where Tab goes on to the next control of the page. */
const step = (by: 1 | -1) => {
  const { model, selected } = getState();
  const siblings = siblingsOf(model.layers, selected).filter(
    ({ id }) => id === selected || !isLockedLayer(id),
  );
  const index = siblings.findIndex((l) => l.id === selected);
  const next = siblings[index + by];
  if (next) selectNear(next.id);
  return !!next;
};

/** What Esc closes while the keyboard is in it. */
const CLOSES = "[popover],[role=dialog],[aria-haspopup][aria-expanded=true]";

/**
 * Whether the keyboard is on a control of Properties. What changes or selects layers with Ctrl/Cmd
 * waits for the canvas or Layers then. What is about all of Studio works everywhere: undo and redo,
 * the zoom, the assistant, and the keys of `reservedKey`.
 */
const inProperties = (target: EventTarget | null) =>
  target instanceof Element && !!target.closest(".inspector");

/** Window-level shortcuts. Fields, menus and the running app keep their keys. */
export function handleShortcut(e: KeyboardEvent) {
  const target = e.target as HTMLElement;
  const state = getState();
  const command = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (e.defaultPrevented || gestureActive() || state.dialog) return;
  const reserved = reservedKey(e);
  if (reserved) {
    e.preventDefault();
    if (reserved === "mode")
      setMode(state.mode === "design" ? "preview" : "design");
    else if (reserved === "bare") setState({ bare: !state.bare });
    else if (reserved === "assistant") toggleAssistant();
    else setState({ dialog: reserved });
    return;
  }
  if (inScreen(target)) return;
  // A property field that is not being edited has nothing of its own to undo.
  const idle =
    target.dataset?.idle === "true" && command && (key === "z" || key === "y");
  if (typesText(e) && !idle) return;
  if (target.closest?.("[role=menu],[role=listbox],dialog")) return;
  // Somebody who types in Properties can be on a button there.
  if (
    !command &&
    e.key.length === 1 &&
    target.closest?.(".inspector") &&
    target.matches("button,input,a")
  )
    return;
  const run = (action: () => unknown) => {
    e.preventDefault();
    void action();
  };
  /** For what changes the selected layers, or goes on from them. The last edit may have selected others just now. */
  const later = (action: () => unknown) => run(() => onSelection(action));
  const chord = state.mode === "design" ? chordAction(e) : undefined;
  if (chord)
    return inProperties(target) || !(state.selected || selectionArrives())
      ? e.preventDefault()
      : run(chord);
  if (command) {
    const own = inProperties(target);
    // The browser would select the text of the whole interface.
    if (key === "a" && !e.shiftKey && !e.altKey)
      return run(() => selectText(target) || own || selectSiblings());
    if (key === "z") return run(e.shiftKey ? redo : undo);
    // With Alt as well, the pointer is in the app. Shift makes others of the rest.
    if (e.altKey) return;
    if (key === "y" && !e.shiftKey) return run(redo);
    if (key === "0") return run(() => zoomTo(1));
    if (key === "=" || key === "+") return run(() => zoomStep(1));
    if (key === "-") return run(() => zoomStep(-1));
    if (state.mode !== "design") return;
    if (key === "k" && !e.shiftKey) return run(openAsk);
    // Nobody looks at the canvas there. The browser would do something else, such as load the page.
    if (own)
      return ["r", "d", "g", "backspace", "[", "]"].includes(key)
        ? e.preventDefault()
        : undefined;
    if (!state.selected && !selectionArrives()) return;
    // The browser would load the page again.
    if (key === "r" && !e.shiftKey) return later(() => renameSelected());
    if (key === "d" && !e.shiftKey)
      return later(() => duplicate(getState().selection));
    if (e.code === "BracketLeft") return run(() => shiftSelection(-1));
    if (e.code === "BracketRight") return run(() => shiftSelection(1));
    if (e.key === "Backspace") return later(unwrapSelection);
    if (key === "g")
      return later(e.shiftKey ? unwrapSelection : () => wrapSelection());
    return;
  }
  if (e.shiftKey && e.code === "Digit1") return run(zoomToFit);
  if (e.shiftKey && e.code === "Digit2") return run(zoomToSelection);
  if (e.altKey) return;
  if (key === "?") return run(() => setState({ dialog: "help" }));
  if (e.shiftKey && ["v", "p", "c", "h"].includes(key)) return;
  if (key === "v")
    return run(() => {
      setMode("design");
      setState({ tool: undefined });
    });
  if (key === "p") return run(() => setMode("preview"));
  const docked = { c: "code", h: "history" }[key];
  if (docked) {
    const { open, tab } = state.panels.bottom;
    return run(() =>
      setPanel("bottom", { open: !(open && tab === docked), tab: docked }),
    );
  }
  if (state.mode !== "design") return;
  if (key === "/") return run(() => openInsert());
  if (state.tool && e.key === "Escape")
    return run(() => setState({ tool: undefined }));
  if (!e.shiftKey && ["t", "f", "r"].includes(key)) {
    if (!mayEdit()) return e.preventDefault();
    if (key === "t") return run(insertText);
    const tool = ({ f: "Stack", r: "Box" } as const)[key];
    if (tool) return run(() => pickTool(tool));
  }
  if (e.shiftKey && key === "a" && (state.selected || selectionArrives()))
    return later(() => wrapSelection());
  if (e.shiftKey && key === "r")
    return run(() => setState({ rulers: !state.rulers }));

  // Also on a handle, which has the focus after it was dragged.
  if (e.key === "F2" && (state.selected || selectionArrives()))
    return later(renameSelected);

  const onCanvas =
    target === document.body ||
    (dom.viewport?.contains(target) &&
      !target.closest(".overlay button,.frame-edge"));
  // The way out is the same wherever the keyboard is, unless something there closes first.
  if (e.key === "Escape") {
    if (target.closest?.(CLOSES)) return;
    // On a screen it is about the layers only where the keyboard is among them.
    const among = onCanvas || !!target.closest?.("[role=tree]");
    if (!isInside(state) && !among) return;
    const chosen = activeLayer(state);
    const isTop = !chosen || !parentOf(state.model.layers, chosen.id);
    // Held down it would leave more than what is on the canvas.
    if (isInside(state) && isTop)
      return e.repeat || run(() => leaveComponent());
    return chosen && run(selectParent);
  }
  // The digits of a keypad type the same.
  if (
    /^\d$/.test(e.key) &&
    !e.shiftKey &&
    (state.selected || selectionArrives()) &&
    (onCanvas || target.closest?.("[role=tree]"))
  )
    return e.repeat
      ? e.preventDefault()
      : later(() => typeOpacity(e.key, e.timeStamp));
  // The remaining keys act on the selection while the canvas has focus.
  const layer = activeLayer(state);
  if (!onCanvas) return;
  if (e.key === "Delete" || e.key === "Backspace")
    return later(() => {
      const { selection } = getState();
      if (selection.length) return removeLayers(selection);
    });
  if (e.key === "Enter" && (layer || selectionArrives())) {
    // Still held down since it saved a field.
    if (e.repeat) return e.preventDefault();
    return later(e.shiftKey ? selectParent : enterSelection);
  }
  if (!layer) return;
  switch (e.key) {
    case "Tab":
      if (step(e.shiftKey ? -1 : 1)) e.preventDefault();
      return;
    case "ArrowLeft":
      return run(() => nudge(layer, -1, 0, e.shiftKey));
    case "ArrowRight":
      return run(() => nudge(layer, 1, 0, e.shiftKey));
    case "ArrowUp":
      return run(() => nudge(layer, 0, -1, e.shiftKey));
    case "ArrowDown":
      return run(() => nudge(layer, 0, 1, e.shiftKey));
  }
}

/** Catches keys that were meant for a text editor before anything else hears them. */
export function catchLateKeys() {
  const passes = new Set(["Tab", "Shift", "Control", "Meta", "Alt"]);
  const key = (e: KeyboardEvent) => {
    if (isTextField(e.target)) return;
    const taken = !passes.has(e.key) && !reservedKey(e) && fieldTaken();
    // The field has the keyboard again, and this key goes there.
    if (isTextField(document.activeElement)) return;
    if (!taken && !meantForText(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!taken) return;
    if (e.key === "Escape") return forgetField();
    notify(
      "The field you typed in is gone. Click where you want to go on, or press Esc.",
    );
  };
  const forget = watchFields();
  const stop = watchReload();
  document.addEventListener("keydown", key, true);
  return () => {
    forget();
    stop();
    document.removeEventListener("keydown", key, true);
  };
}

/** Whether a clipboard shortcut is about layers rather than about text somewhere on the page. */
function aboutLayers(e: ClipboardEvent) {
  const { mode, dialog, editing } = getState();
  const { target } = e;
  return (
    mode === "design" &&
    !dialog &&
    !editing &&
    !e.defaultPrevented &&
    !isTextField(target) &&
    !inProperties(target) &&
    !inScreen(target)
  );
}
/** Copy, cut and paste layers with the shortcuts of the browser. */
export function listenToClipboard() {
  const take = (read: () => string | undefined) => (e: ClipboardEvent) => {
    if (textSelected()) return;
    const text = aboutLayers(e) ? read() : undefined;
    if (!text) return;
    e.preventDefault();
    e.clipboardData?.setData("text/plain", text);
  };
  const copy = take(copySelection);
  const cut = take(cutSelection);
  const put = (e: ClipboardEvent) => {
    if (!aboutLayers(e)) return;
    e.preventDefault();
    void paste(e.clipboardData?.getData("text/plain") || undefined);
  };
  document.addEventListener("pointerdown", dropText, true);
  document.addEventListener("copy", copy);
  document.addEventListener("cut", cut);
  document.addEventListener("paste", put);
  return () => {
    document.removeEventListener("pointerdown", dropText, true);
    document.removeEventListener("copy", copy);
    document.removeEventListener("cut", cut);
    document.removeEventListener("paste", put);
  };
}
