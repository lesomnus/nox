// What the assistant hears about the layout after an edit, for the person: words that break in the
// middle, and what does not fit. Every frame looks for it once nothing has happened for a moment, so
// no edit waits for it.
import { useMemo, useSyncExternalStore } from "react";
import type { Layer } from "../../../../tooling/catalog";
import type { LayoutProblems } from "../frame/protocol";
import { useIssues } from "../state/issues";
import type { Issue } from "../state/lint";
import {
  getState,
  isBusy,
  layerById,
  nameOfLayer,
  select,
  setFrame,
  setMode,
  subscribe,
  useStudio,
} from "../state/store";
import { textNear } from "../state/tidy";
import { dom, onGeometry } from "./dom";
import { gestureActive } from "./gesture";
import { reveal } from "./view";

type Kind = "past" | "bottom" | "broken" | "over";
const kinds: readonly Kind[] = ["broken", "past", "bottom", "over"];
export type LayoutProblem = {
  kind: Kind;
  /** The layer, as a list like that of a finding. */
  layers: [string];
  frame: number;
  width: number;
  copies: readonly number[];
  message: string;
};
type Raw = Omit<LayoutProblem, "message"> & { name: string; word?: string };
type Found = {
  file: string;
  frames: readonly number[];
  /** How many layers the version had. As long as it is the same, so are their IDs. */
  count: number;
  problems: readonly Raw[];
  /** Every frame has a main heading. */
  heading: boolean;
};
let found: Found | undefined;
const listeners = new Set<() => void>();
const onFound = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

const QUIET_MS = 700;
/** What the layout depends on, as far as Studio knows. */
function keyNow() {
  const { model, frames, frameStates, shownState, opened } = getState();
  return JSON.stringify([
    ...[model.file, model.revision, frames, frameStates, shownState],
    opened.ids,
  ]);
}
/** Whether every frame shows the version, and nobody is about to change it. */
function isCalm() {
  const { model, frames, mode, passing, drag } = getState();
  if (mode !== "design" || passing || drag || gestureActive()) return false;
  return (
    !isBusy(getState()) &&
    frames.every((_, i) => {
      const link = dom.links[i];
      return link?.settled && link.mirror?.revision === model.revision;
    })
  );
}
/** Starts once the browser has nothing better to do. */
const idle = () =>
  new Promise<void>((resolve) =>
    // Safari has none.
    "requestIdleCallback" in window
      ? requestIdleCallback(() => resolve(), { timeout: 2000 })
      : setTimeout(resolve, 50),
  );

function read(problems: LayoutProblems, frame: number, width: number): Raw[] {
  const { layers } = getState().model;
  // The code of the screen can say anything.
  const where = problems.where ?? {};
  return kinds.flatMap((kind) => {
    const ids = problems[kind];
    if (!Array.isArray(ids)) return [];
    return ids.slice(0, 20).flatMap((id): Raw[] => {
      // The room that is too small for a word is what breaks it, so that is said already.
      if (kind === "over" && problems.broken?.includes?.(id)) return [];
      const layer = layers.find((l) => l.id === id);
      if (!layer) return [];
      const { copies, word } = where[layer.id] ?? {};
      const at = Array.isArray(copies) ? copies.filter(Number.isInteger) : [];
      return [
        {
          ...{ kind, layers: [layer.id], name: layer.name, frame, width },
          copies: at.length ? at.slice(0, 20) : [0],
          ...(kind === "broken" && word && { word: String(word).slice(0, 60) }),
        },
      ];
    });
  });
}

/** Looks at the frames after every change, until the returned function is called. */
export function watchLayout() {
  let wanted = "";
  /** What `wanted` was when the frames were looked at last. */
  let done = "";
  let timer = 0;
  let working = false;
  const later = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = 0;
      void look();
    }, QUIET_MS);
  };
  const heard = () => {
    const now = keyNow();
    if (now !== wanted) {
      wanted = now;
      later();
    } else if (wanted !== done && !timer && !working) later();
  };
  async function look() {
    if (working || !isCalm()) return;
    const key = wanted;
    const { model, frames } = getState();
    const problems: Raw[] = [];
    let heading = true;
    working = true;
    try {
      for (const [frame, width] of frames.entries()) {
        await idle();
        if (key !== keyNow() || !isCalm()) return;
        const answer = await dom.links[frame]?.capture({
          ...{ width, layout: true },
        });
        // The page started over, or has another version by now.
        if (!answer || key !== keyNow()) return;
        // It is not as wide as it should be, or shows an error.
        if (!answer.layout || answer.revision !== model.revision) continue;
        problems.push(...read(answer.layout, frame, width));
        heading &&= answer.layout.heading === true;
      }
      done = key;
      const { file, layers } = model;
      found = { file, frames, count: layers.length, problems, heading };
      for (const notify of listeners) notify();
    } catch {
      // The frame does not answer. The next change is another try.
      done = key;
    } finally {
      working = false;
      if (wanted !== done) later();
    }
  }
  const stops = [subscribe(heard), onGeometry(heard)];
  heard();
  return () => {
    clearTimeout(timer);
    wanted = done = "";
    for (const stop of stops) stop();
  };
}

const none: readonly LayoutProblem[] = [];
function messageOf(
  { kind, width, word }: Raw,
  layer: Layer,
  layers: readonly Layer[],
) {
  const text = textNear(layers, layer.id);
  const what = !text
    ? nameOfLayer(layer)
    : text.startsWith("around “")
      ? `${nameOfLayer(layer)} ${text}`
      : `“${text.length > 60 ? `${text.slice(0, 59)}…` : text}”`;
  return {
    broken: `At ${width} px, ${word ? `“${word}”` : what} breaks in the middle of the word.`,
    past: `At ${width} px, ${what} goes on past the right edge, where it is cut off.`,
    bottom: `At ${width} px, ${what} goes on past the bottom edge, where it is cut off.`,
    over: `At ${width} px, ${what} does not fit into the room that it has.`,
  }[kind];
}
/** What is wrong with the layout in the frames that are shown. */
export function useLayoutProblems(): readonly LayoutProblem[] {
  const now = useSyncExternalStore(onFound, () => found);
  const model = useStudio((s) => s.model);
  const frames = useStudio((s) => s.frames);
  return useMemo(() => {
    if (!now?.problems.length || now.file !== model.file) return none;
    // What was found before an edit stays until the frames were looked at again.
    if (now.count !== model.layers.length) return none;
    return now.problems.flatMap(({ name, ...problem }) => {
      const [id] = problem.layers;
      const layer = model.layers.find((l) => l.id === id);
      if (layer?.name !== name) return [];
      if (frames[problem.frame] !== problem.width) return [];
      const message = messageOf({ name, ...problem }, layer, model.layers);
      return [{ ...problem, message }];
    });
  }, [now, model, frames]);
}
/** What is wrong with the code, without what the page on the canvas shows to be right. */
export function useCodeIssues() {
  const issues = useIssues();
  const file = useStudio((s) => s.model.file);
  const now = useSyncExternalStore(onFound, () => found);
  const heading = now?.file === file && now.heading;
  return heading ? issues.filter((i) => i.about !== "heading") : issues;
}
/** The same problem in two frames of one width, which show states, is one. */
export const distinct = (problems: readonly LayoutProblem[]) => [
  ...new Map(
    problems.map((p) => [`${p.kind} ${p.layers} ${p.width}`, p]),
  ).values(),
];
/** The same for the list of issues. */
export function useLayoutIssues(): readonly Issue[] {
  const problems = useLayoutProblems();
  const layers = useStudio((s) => s.model.layers);
  return useMemo(
    () =>
      distinct(problems).map((problem) => ({
        layer: problem.layers[0],
        line: layers.find((l) => l.id === problem.layers[0])?.line ?? 1,
        message: problem.message,
        show: () => showProblem(problem),
      })),
    [problems, layers],
  );
}
/** Selects the layer in the frame where it is wrong. */
export function showProblem({ frame, layers: [id], copies }: LayoutProblem) {
  if (!layerById(getState(), id)) return;
  setMode("design");
  setFrame(frame);
  select(id, copies[0]);
  reveal(id);
}
