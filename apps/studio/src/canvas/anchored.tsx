import { useEffect, useRef, type HTMLAttributes } from "react";
import { getState, useStudio, type Rect } from "../state/store";
import { dom, useGeometry } from "./dom";
import { useFollow } from "./follow";
import type { FrameNode } from "./mirror";
import { panBy } from "./view";

/** Room for the size of the selection between it and the box. */
const GAP = 32;
/** The rulers are at the top and on the left. */
const EDGE = { top: 28, side: 28, end: 12 };

/** What it is near enough for if the first distance has no room. The outline still shows. */
const LEAST = 10;

/** How much of the selection stays in view above or below a box. */
const SEEN = 96;
/** A box that is not taller than this leaves out what is not needed. */
const LOW = 320;

type Size = { width: number; height: number };
type Edges = { left: number; top: number; right: number; bottom: number };
type Side = "below" | "above" | "right" | "left";
const sides: readonly Side[] = ["below", "above", "right", "left"];

/** Where a box is on a side of something, if it has room there without covering that. */
function besides(side: Side, at: Edges, box: Size, pane: Size, gap: number) {
  const most = {
    left: pane.width - EDGE.end - box.width,
    top: pane.height - EDGE.end - box.height,
  };
  const into = (value: number, least: number, most: number) =>
    Math.max(least, Math.min(value, most));
  const left = into(at.left, EDGE.side, most.left);
  const top = into(at.top, EDGE.top, most.top);
  const place = {
    below: { left, top: Math.max(EDGE.top, at.bottom + gap) },
    above: { left, top: Math.min(most.top, at.top - gap - box.height) },
    right: { left: Math.max(EDGE.side, at.right + gap), top },
    left: { left: Math.min(most.left, at.left - gap - box.width), top },
  }[side];
  const fits =
    place.left >= EDGE.side &&
    place.left <= most.left &&
    place.top >= EDGE.top &&
    place.top <= most.top;
  return fits ? place : undefined;
}

/** The first side with room, and the side that it is on already before that. */
export function placeBeside(
  at: Edges,
  box: Size,
  pane: Size,
  gap: number,
  now?: Side,
) {
  const order = now ? [now, ...sides.filter((s) => s !== now)] : sides;
  for (const distance of gap > LEAST ? [gap, LEAST] : [gap])
    for (const side of order) {
      const place = besides(side, at, box, pane, distance);
      if (place) return { side, ...place };
    }
}

/**
 * How tall a box may be so that there is a place for it which covers nothing. In a wide pane that is
 * beside the selection, and otherwise both share the height.
 */
export function tallest(at: Edges, box: Size, pane: Size) {
  const width = pane.width - EDGE.side - EDGE.end;
  const height = pane.height - EDGE.top - EDGE.end;
  const seen = (length: number) => Math.min(SEEN, length) + LEAST;
  return width >= box.width + seen(at.right - at.left)
    ? height
    : height - seen(at.bottom - at.top);
}

/**
 * How far something has to move so that a box has room on one of its sides, or undefined if the
 * box is too large for the pane. As much of it as possible stays in view.
 */
export function roomFor(at: Edges, box: Size, pane: Size) {
  const gap = LEAST;
  const end = { x: pane.width - EDGE.end, y: pane.height - EDGE.end };
  if (EDGE.side + box.width > end.x || EDGE.top + box.height > end.y) return;
  const moves = [
    { x: 0, y: end.y - box.height - gap - at.bottom },
    { x: 0, y: EDGE.top + box.height + gap - at.top },
    { x: end.x - box.width - gap - at.right, y: 0 },
    { x: EDGE.side + box.width + gap - at.left, y: 0 },
  ];
  const visible = ({ x, y }: { x: number; y: number }) => {
    const length = (from: number, to: number, least: number, most: number) =>
      Math.max(0, Math.min(to, most) - Math.max(from, least));
    return (
      length(at.left + x, at.right + x, EDGE.side, end.x) *
      length(at.top + y, at.bottom + y, EDGE.top, end.y)
    );
  };
  return moves.reduce((best, move) => {
    const gain = visible(move) - visible(best);
    const less = Math.hypot(best.x, best.y) - Math.hypot(move.x, move.y);
    return gain > 1 || (gain > -1 && less > 0) ? move : best;
  });
}

/**
 * A box of Studio next to something on the canvas: below it, or above or beside it where that has
 * no room. It stays inside the pane, also when what it is about is scrolled away or gone. With
 * `clear` it never opens over what it is about: the canvas moves if no side has room, and the box is
 * not taller than there is room for.
 */
export function Anchored({
  area,
  on = [],
  gap = GAP,
  clear = false,
  children,
  ...props
}: HTMLAttributes<HTMLElement> & {
  area: () => Rect | undefined;
  on?: readonly (FrameNode | undefined)[];
  gap?: number;
  clear?: boolean;
  [data: `data-${string}`]: unknown;
}) {
  useGeometry();
  const view = useStudio((s) => s.view);
  const box = useRef<HTMLElement>(null);
  /** Where it was, for the moment in which its element is replaced by a new one. */
  const last = useRef<Rect>(undefined);
  const side = useRef<Side>(undefined);
  /** What it had to be placed for. A person can move the canvas as they like after that. */
  const settled = useRef("");
  const place = () => {
    const node = box.current;
    const pane = dom.viewport;
    if (!node || !pane) return;
    const rect = (last.current = area() ?? last.current);
    const { clientWidth: width, clientHeight: height } = pane;
    const { x, y, zoom } = view;
    const at = rect
      ? {
          left: x + rect.x * zoom,
          top: y + rect.y * zoom,
          right: x + (rect.x + rect.width) * zoom,
          bottom: y + (rect.y + rect.height) * zoom,
        }
      : {
          left: (width - node.offsetWidth) / 2,
          top: 0,
          right: width / 2,
          bottom: height / 3,
        };
    const room = { width, height };
    if (clear && rect) {
      const most = tallest(at, { width: node.offsetWidth, height: 0 }, room);
      const limit = `${Math.max(0, Math.floor(most))}px`;
      if (node.style.maxHeight !== limit) node.style.maxHeight = limit;
      node.toggleAttribute("data-low", most < LOW);
    }
    const own = { width: node.offsetWidth, height: node.offsetHeight };
    // It does not jump to another side only because its text has got longer.
    const found = placeBeside(at, own, room, gap, side.current);
    side.current = found?.side ?? side.current;
    // Nothing moves away under a pointer that drags.
    if (clear && rect && !getState().drag) {
      const now = JSON.stringify([rect, own, room]);
      const move =
        found || now === settled.current ? undefined : roomFor(at, own, room);
      settled.current = now;
      // Not while React draws.
      if (move) queueMicrotask(() => panBy(move.x, move.y));
    }
    const top =
      found?.top ??
      Math.max(
        EDGE.top,
        Math.min(at.bottom + gap, height - EDGE.end - own.height),
      );
    const left =
      found?.left ??
      Math.max(EDGE.side, Math.min(at.left, width - EDGE.end - own.width));
    const next = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    if (node.style.transform !== next) node.style.transform = next;
  };
  useFollow(place, on);
  const latest = useRef(place);
  latest.current = place;
  useEffect(() => {
    const sizes = new ResizeObserver(() => latest.current());
    if (box.current) sizes.observe(box.current);
    if (dom.viewport) sizes.observe(dom.viewport);
    return () => sizes.disconnect();
  }, []);
  return (
    <section ref={box} {...props}>
      {children}
    </section>
  );
}
