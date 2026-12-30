import {
  getState,
  placeNow,
  setState,
  shownPreview,
  type PreviewState,
  type StudioState,
} from "./store";

const PATH = "/__nox/preview-states";
/** What was typed before, for every screen of the workspace. */
export async function loadPreviewStates() {
  const answer = await fetch(PATH);
  if (answer.ok) setState({ previewStates: await answer.json() });
}
/** Keeps the states of a screen in place of those it had. */
export async function savePreviewStates(
  path: string,
  states: readonly PreviewState[],
) {
  const answer = await fetch(PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path, states }),
  });
  if (!answer.ok)
    throw new Error((await answer.text()) || "The states were not saved.");
  setState({ previewStates: { ...getState().previewStates, [path]: states } });
  const { frameStates } = getState();
  const names = ["", ...states.map((s) => s.name)];
  if (!frameStates || frameStates.every((name) => names.includes(name))) return;
  // The frames show what there is now.
  compareStates();
  if (states.length) compareStates();
}

/** Shows another state, in the frame that is being edited if each has its own. */
export function showPreview(name: string) {
  const { frame, frameStates } = getState();
  setState(
    frameStates
      ? { frameStates: frameStates.map((s, i) => (i === frame ? name : s)) }
      : { shownState: name },
  );
}

const NONE: readonly PreviewState[] = [];
export const statesOf = (s: StudioState) =>
  s.previewStates[placeNow(s)] ?? NONE;

/** One frame, or one for every state. All of them can be edited. */
export function compareStates() {
  const state = getState();
  const { frameWidth, frameStates } = state;
  if (frameStates)
    return setState({
      shownState: shownPreview(state)?.name ?? "",
      frameStates: undefined,
      frames: [frameWidth],
      frame: 0,
    });
  const names = statesOf(state).map((s) => s.name);
  // What the setup gives stands next to a single one.
  const all = names.length > 1 ? names : ["", ...names];
  setState({
    below: undefined,
    frameStates: all,
    frames: all.map(() => frameWidth),
    frame: Math.max(0, all.indexOf(shownPreview(state)?.name ?? "")),
  });
}
