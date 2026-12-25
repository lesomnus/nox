import { getState, setState, type Rect, type View } from "../state/store";
import { dom, framesShown, nodeOf, rectOf, union } from "./dom";

export const minZoom = 0.1;
export const maxZoom = 8;
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export function panBy(dx: number, dy: number) {
  const { view } = getState();
  setState({ view: { ...view, x: view.x + dx, y: view.y + dy } });
}
/** Zoom while keeping the given client point still. Defaults to the center. */
export function zoomTo(
  zoom: number,
  at?: { clientX: number; clientY: number },
) {
  const box = dom.viewport?.getBoundingClientRect();
  if (!box) return;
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
const FRAME_GAP = 80;
/** Where each frame starts on the canvas. */
export function frameStarts(frames: readonly number[]) {
  let x = 0;
  return frames.map((width) => {
    const start = x;
    x += width + FRAME_GAP;
    return start;
  });
}
/** The area with every frame. */
function framesRect(): Rect {
  const { frames } = getState();
  const starts = frameStarts(frames);
  const rects = framesShown().map((art, i) => ({
    x: starts[i],
    y: 0,
    width: frames[i],
    height: art.offsetHeight,
  }));
  return rects.length ? union(rects) : { x: 0, y: 0, width: 0, height: 0 };
}
/** Fit every frame. Never enlarge a small screen beyond its real size. */
export const zoomToFit = () => show(framesRect(), 1);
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
/** The middle of all frames, in pixels from the corner of the canvas. */
export function frameCenter() {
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

/** Pan just enough to bring a layer picked elsewhere into view. */
export function reveal(id: string) {
  const node = nodeOf(id);
  const box = dom.viewport?.getBoundingClientRect();
  if (!node || !box) return;
  const r = node.getBoundingClientRect();
  const margin = 32;
  const shift = (start: number, end: number, min: number, max: number) =>
    end < min + margin || start > max - margin
      ? (min + max) / 2 - (start + end) / 2
      : 0;
  const dx = shift(r.left, r.right, box.left, box.right);
  const dy = shift(r.top, r.bottom, box.top, box.bottom);
  if (dx || dy) panBy(dx, dy);
}
