import type { Guide, Rect } from "../state/store";
import { bottom, rectOf, right } from "./dom";
import type { FrameNode } from "./mirror";
import { flowAxis, flowChildren, type Axis } from "./spacing";

/** How close on the screen something has to be to snap, in pixels. */
export const REACH = 4;

type Line = { at: number; start: number; end: number };
const sizeOf = (r: Rect, axis: Axis) => (axis === "x" ? r.width : r.height);
const startOf = (r: Rect, axis: Axis) => (axis === "x" ? r.x : r.y);
const endOf = (r: Rect, axis: Axis) => (axis === "x" ? right(r) : bottom(r));
const middleOf = (r: Rect, axis: Axis) =>
  startOf(r, axis) + sizeOf(r, axis) / 2;
const other = (axis: Axis): Axis => (axis === "x" ? "y" : "x");

/** Both edges and the centre of a box, along one axis. */
export const linesOf = (r: Rect, axis: Axis): Line[] =>
  [startOf(r, axis), middleOf(r, axis), endOf(r, axis)].map((at) => ({
    at,
    start: startOf(r, other(axis)),
    end: endOf(r, other(axis)),
  }));
/** A guide along a line that also passes the box that lines up with it. */
export const along = (line: Line, box: Rect, axis: Axis): Guide => ({
  axis,
  at: line.at,
  start: Math.min(line.start, startOf(box, other(axis))),
  end: Math.max(line.end, endOf(box, other(axis))),
});
/** A labelled line across a box, which tells its size. */
export const across = (r: Rect, axis: Axis, label?: string): Guide => ({
  axis: other(axis),
  at: middleOf(r, other(axis)),
  start: startOf(r, axis),
  end: endOf(r, axis),
  label: label ?? String(Math.round(sizeOf(r, axis))),
});

export function nearest<T>(
  items: readonly T[],
  distance: (item: T) => number,
  reach: number,
) {
  let best: T | undefined;
  let least = reach;
  for (const item of items) {
    const d = Math.abs(distance(item));
    if (d < least) [best, least] = [item, d];
  }
  return best;
}

/** The area inside the borders and the padding. */
function contentOf(node: FrameNode): Rect {
  const r = rectOf(node);
  const { border, padding } = node.look;
  const px = (side: keyof typeof border) => border[side] + padding[side];
  return {
    x: r.x + px("left"),
    y: r.y + px("top"),
    width: r.width - px("left") - px("right"),
    height: r.height - px("top") - px("bottom"),
  };
}

/**
 * Sizes at which the dragged edge meets the edge or centre of the parent or a sibling, or at
 * which the element is as large as a sibling. Everything is measured before the drag.
 */
export function sizeSnapper(
  node: FrameNode,
  axis: Axis,
  sign: number,
  ratio: number,
  /** Where the lines of the rulers are, which hold wherever the element is. */
  pulled: readonly number[] = [],
) {
  const from = rectOf(node);
  const parent = node.parent;
  if (!parent) return () => undefined;
  const siblings = flowChildren(parent)
    .filter((c) => c.node !== node)
    .map((c) => c.rect);
  // Siblings behind the edge move along with it.
  const fixed = flowAxis(parent) === axis ? [] : siblings;
  const edge = sign > 0 ? endOf(from, axis) : startOf(from, axis);
  const own = sizeOf(from, axis);
  const lines = pulled.map((at) => ({
    at,
    start: startOf(from, other(axis)),
    end: endOf(from, other(axis)),
  }));
  const stops = [
    ...lines.map((line) => ({
      size: own + (sign * (line.at - edge)) / ratio,
      guide: along(line, from, axis),
    })),
    ...[contentOf(parent), ...fixed].flatMap((r) =>
      linesOf(r, axis).map((line) => ({
        size: own + (sign * (line.at - edge)) / ratio,
        guide: along(line, from, axis),
      })),
    ),
    ...siblings.map((r) => ({
      size: sizeOf(r, axis),
      guide: across(r, axis, `= ${Math.round(sizeOf(r, axis))}`),
    })),
  ].filter(({ size }) => size >= 1 && Math.abs(size - own) > 0.5);
  return (size: number, zoom: number) => {
    const stop = nearest(stops, (s) => (s.size - size) * ratio, REACH / zoom);
    // Every reason for the same size is worth showing.
    return (
      stop && {
        size: stop.size,
        guides: stops
          .filter((s) => Math.abs(s.size - stop.size) < 0.5)
          .map((s) => s.guide),
      }
    );
  };
}

/** Moves a box so that its edges or centre line up with others in the same container. */
export function snapBox(
  box: Rect,
  others: readonly Rect[],
  reach: number,
  pulled: Readonly<Record<Axis, readonly number[]>> = { x: [], y: [] },
) {
  const guides: Guide[] = [];
  const offset = { x: 0, y: 0 };
  for (const axis of ["x", "y"] as const) {
    const lines = [
      ...others.flatMap((r) => linesOf(r, axis)),
      ...pulled[axis].map((at) => ({
        at,
        start: startOf(box, other(axis)),
        end: endOf(box, other(axis)),
      })),
    ];
    const pairs = lines.flatMap((line) =>
      linesOf(box, axis).map((own) => ({ line, by: line.at - own.at })),
    );
    const best = nearest(pairs, (p) => p.by, reach);
    if (!best) continue;
    offset[axis] = best.by;
    guides.push(along(best.line, box, axis));
  }
  return { offset, guides };
}
