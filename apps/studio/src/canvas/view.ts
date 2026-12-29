import { getState, setState, type Rect, type View } from "../state/store";
import { isEmpty } from "../state/nesting";
import { TALLEST } from "./mirror";
import { dom, frameStarts, nodeOf, rectOf, toClient, union } from "./dom";

export const minZoom = 0.1;
export const maxZoom = 8;
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

function shift(dx: number, dy: number) {
  fitting = false;
  const { view } = getState();
  setState({ view: { ...view, x: view.x + dx, y: view.y + dy } });
}
export function panBy(dx: number, dy: number) {
  followWindow();
  shift(dx, dy);
}

const sizeNow = () => ({
  width: dom.viewport?.clientWidth ?? 0,
  height: dom.viewport?.clientHeight ?? 0,
  window: `${innerWidth} ${innerHeight}`,
});
/** The canvas that the view is for, and the window it was in. */
let size: ReturnType<typeof sizeNow> | undefined;
/** Call it when the canvas has a new size for whatever reason. A panel does not move the view. */
export const canvasMeasured = () => void (size = sizeNow());
/**
 * A window that changes its size keeps a centered frame in the center. The page hears of the new
 * size late, and a key or the wheel can come before, so whatever moves the view asks for it first.
 */
export function followWindow() {
  if (!size || size.window === `${innerWidth} ${innerHeight}`) return;
  const last = size;
  const next = (size = sizeNow());
  const center = frameCenter();
  const move = (axis: "x" | "y", length: "width" | "height") =>
    Math.abs(center[axis] - last[length] / 2) < 2
      ? (next[length] - last[length]) / 2
      : 0;
  const [dx, dy] = [move("x", "width"), move("y", "height")];
  const fitted = frameFits(last.width);
  if (dx || dy) shift(dx, dy);
  if (fitted && !frameFits(next.width)) bringBack(next.width);
}
/** Zoom while keeping the given client point still. Defaults to the center. */
export function zoomTo(
  zoom: number,
  at?: { clientX: number; clientY: number },
) {
  const box = dom.viewport?.getBoundingClientRect();
  if (!box) return;
  followWindow();
  fitting = false;
  const { view } = getState();
  const next = clamp(zoom, minZoom, maxZoom);
  const x = at ? at.clientX - box.x : box.width / 2;
  const y = at ? at.clientY - box.y : box.height / 2;
  const scale = next / view.zoom;
  setState({
    view: {
      x: x - (x - view.x) * scale,
      y: y - (y - view.y) * scale,
      zoom: next,
    },
  });
}
export const zoomBy = (
  factor: number,
  at?: { clientX: number; clientY: number },
) => zoomTo(getState().view.zoom * factor, at);

const stops = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
export function zoomStep(direction: 1 | -1) {
  const { zoom } = getState().view;
  const next =
    direction > 0
      ? stops.find((s) => s > zoom + 0.001)
      : [...stops].reverse().find((s) => s < zoom - 0.001);
  if (next) zoomTo(next);
}

function show(rect: Rect, limit: number, margin = 64) {
  const { viewport } = dom;
  if (!viewport) return;
  canvasMeasured();
  const { clientWidth: width, clientHeight: height } = viewport;
  const zoom = clamp(
    Math.min(
      (width - 2 * margin) / Math.max(1, rect.width),
      (height - 2 * margin) / Math.max(1, rect.height),
    ),
    minZoom,
    limit,
  );
  const view: View = {
    zoom,
    x: Math.round(width / 2 - (rect.x + rect.width / 2) * zoom),
    y: Math.round(height / 2 - (rect.y + rect.height / 2) * zoom),
  };
  setState({ view, viewReady: true });
}
/** The card with templates hangs over the frame of an empty screen. See `EmptyScreen`. */
const CARD = 300;
const heightOf = (frame: number) => {
  const shown = dom.links[frame]?.height.shown ?? 80;
  return isEmpty(getState().model) ? Math.max(shown, CARD) : shown;
};
/** The area with every frame. */
function framesRect(): Rect {
  const { frames } = getState();
  const starts = frameStarts(frames);
  const rects = frames.map((_, i) => ({
    x: starts[i],
    y: 0,
    width: frames[i],
    height: heightOf(i),
  }));
  return rects.length ? union(rects) : { x: 0, y: 0, width: 0, height: 0 };
}
/** Fit every frame. Never enlarge a small screen beyond its real size. */
export const zoomToFit = () => show(framesRect(), 1);
let fitting = false;
/** Images and fonts change the height of a page for a moment after it was measured first. */
const SETTLE_MS = 2000;
let opened = 0;
/** The person does something, so the view must not move by itself any more. */
export function keepView() {
  if (opened) fitting = false;
}
/** Fit every frame once each has loaded and has its height. */
export function fitWhenLoaded() {
  zoomToFit();
  fitting = true;
  opened = 0;
  framesMeasured();
}
/** Call it when a frame was measured. */
export function framesMeasured() {
  revealAwaited();
  const loaded = getState().frames.every((_, i) => dom.links[i]?.settled);
  if (!fitting || !loaded) return;
  if (opened && performance.now() - opened > SETTLE_MS) return keepView();
  open();
  // A version that throws has no size yet.
  if (
    getState().frames.every((_, i) => dom.links[i]?.mirror?.snapshot.rendered)
  )
    opened ||= performance.now();
}
/** A page that would be too small to work on starts at its top instead. */
const LEGIBLE = 0.5;
const MARGIN = 64;
function open() {
  const rect = framesRect();
  const { clientWidth: width = 0, clientHeight: height = 0 } =
    dom.viewport ?? {};
  const wide = Math.min(1, (width - 2 * MARGIN) / Math.max(1, rect.width));
  const high = (height - 2 * MARGIN) / Math.max(1, rect.height);
  if (high >= Math.min(LEGIBLE, wide)) return zoomToFit();
  const zoom = clamp(wide, minZoom, 1);
  const x = Math.round(width / 2 - (rect.x + rect.width / 2) * zoom);
  setState({ view: { zoom, x, y: MARGIN }, viewReady: true });
}
/** Whether the whole width of all frames is in view in a canvas of this width. */
export function frameFits(width: number) {
  const { view } = getState();
  return view.x >= 0 && view.x + framesRect().width * view.zoom <= width;
}
/** Centers the frames in a narrower canvas, and makes them smaller only if it has to be. */
export function bringBack(width: number) {
  const { view } = getState();
  const free = width - framesRect().width * view.zoom;
  if (free < 32) zoomToFit();
  else setState({ view: { ...view, x: Math.round(free / 2) } });
}
/** Room for the handle of a frame and a little more. */
const EDGE = 24;
/** The zoom that was given up for a wide frame. It comes back when there is room for it. */
let givenUp: { zoom: number; now: number } | undefined;
/**
 * Moves the active frame into view after its width changed, smaller only if it has to be. If all
 * frames were in view with the widths of `before`, they are what is kept there.
 */
export function keepFrame(before: readonly number[]) {
  const width = dom.viewport?.clientWidth;
  if (!width) return;
  const { view, frames, frame } = getState();
  const reach = (all: readonly number[]) =>
    (frameStarts(all).at(-1) ?? 0) + (all.at(-1) ?? 0);
  const together =
    frames.length > 1 &&
    view.x >= 0 &&
    view.x + reach(before) * view.zoom <= width;
  const start = together ? 0 : (frameStarts(frames)[frame] ?? 0);
  const size = together ? reach(frames) : frames[frame];
  const wanted = givenUp?.now === view.zoom ? givenUp.zoom : view.zoom;
  const zoom = clamp((width - 2 * EDGE) / size, minZoom, wanted);
  givenUp = zoom < wanted ? { zoom: wanted, now: zoom } : undefined;
  const own = size * zoom;
  const left = view.x + start * view.zoom;
  if (left >= 0 && left + own + EDGE <= width && zoom === view.zoom) return;
  const x = Math.round((width - own) / 2);
  // What is at the top stays there.
  const y = view.y * (view.y < 0 ? zoom / view.zoom : 1);
  setState({ view: { zoom, x: x - start * zoom, y } });
}
/** The middle of all frames, in pixels from the corner of the canvas. */
function frameCenter() {
  const { view } = getState();
  const { width, height } = framesRect();
  return {
    x: view.x + (width / 2) * view.zoom,
    y: view.y + (height / 2) * view.zoom,
  };
}
/** Bounds of everything that is selected in the active frame. */
export function selectionRect() {
  const { selection, instance } = getState();
  const nodes = selection.flatMap(
    (id) => nodeOf(id, selection.length > 1 ? 0 : instance) ?? [],
  );
  return nodes.length ? union(nodes.map(rectOf)) : undefined;
}
export function zoomToSelection() {
  const rect = selectionRect();
  if (rect) show(rect, 4, 96);
}

let awaited: { id: string; revision: string; far?: boolean } | undefined;
/**
 * Bring something into view as soon as the frame shows it, such as a dialog that opens. With `far`,
 * something that is partly in view stays where it is.
 */
export function revealWhenShown(id: string, far = false) {
  awaited = { id, revision: getState().model.revision, far };
  revealAwaited();
}
function revealAwaited() {
  if (!awaited) return;
  if (awaited.revision !== getState().model.revision)
    return void (awaited = undefined);
  const node = nodeOf(awaited.id);
  const box = dom.viewport?.getBoundingClientRect();
  if (!node?.box.width || !box) return;
  const { id, far } = awaited;
  awaited = undefined;
  if (far) return reveal(id);
  const r = toClient(rectOf(node));
  const by = (start: number, end: number, min: number, max: number) =>
    start < min || end > max ? (min + max) / 2 - (start + end) / 2 : 0;
  const dx = by(r.left, r.right, box.left, box.right);
  const dy = by(r.top, r.bottom, box.top, box.bottom);
  if (dx || dy) panBy(dx, dy);
}

/** Whether something begins below the end of a page that is too tall for its frame. */
export function isBeyond({ y }: Rect) {
  const { shown = 0 } = dom.link?.height ?? {};
  return shown >= TALLEST && y >= shown;
}
/** Where the canvas shows something, which is the end of the frame for what is beyond it. */
export const shownPart = (rect: Rect): Rect =>
  isBeyond(rect) ? { ...rect, y: dom.link!.height.shown, height: 0 } : rect;

/** Pan just enough to bring a layer picked elsewhere into view. */
export function reveal(id: string) {
  const node = nodeOf(id);
  const box = dom.viewport?.getBoundingClientRect();
  if (!node || !box) return;
  const r = toClient(shownPart(rectOf(node)));
  const margin = 32;
  const by = (start: number, end: number, min: number, max: number) =>
    end < min + margin || start > max - margin
      ? (min + max) / 2 - (start + end) / 2
      : 0;
  const dx = by(r.left, r.right, box.left, box.right);
  const dy = by(r.top, r.bottom, box.top, box.bottom);
  if (dx || dy) panBy(dx, dy);
}
